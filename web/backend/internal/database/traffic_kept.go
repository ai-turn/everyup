package database

import (
	"bytes"
	"encoding/gob"
	"sync"
	"time"
)

// keptData is a row of traffic_slots or traffic_hours. data is nil when there is none.
type keptData struct {
	rowSum
	data []byte
}

func keptTable(length time.Duration) string {
	if length == time.Hour {
		return "traffic_hours"
	}
	return "traffic_slots"
}

// readKept reads what is kept of the slot or hour at start.
func readKept(scope trafficScope, start time.Time, length time.Duration) (keptData, error) {
	kept, err := readKeptRange(scope, start, start.Add(length), length)
	return kept[start.Unix()], err
}

func readKeptRange(scope trafficScope, from, to time.Time, length time.Duration) (map[int64]keptData, error) {
	rows, err := Reader.Query(`SELECT slot, row_count, id_sum, data FROM `+keptTable(length)+`
		WHERE source = ? AND service_id = ? AND agent_id = ? AND service_name = ? AND slot >= ? AND slot < ?`,
		scope.source, scope.serviceID, scope.agentID, scope.serviceName, from.Unix(), to.Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	kept := map[int64]keptData{}
	for rows.Next() {
		var slot int64
		var row keptData
		if err := rows.Scan(&slot, &row.rows, &row.idSum, &row.data); err != nil {
			return nil, err
		}
		kept[slot] = row
	}
	return kept, rows.Err()
}

// keptAhead reads what is kept of one scope many slots or hours at a time, for going through them in order.
// A server's week is thousands of them, and a query takes as long as decoding what it returns. What it
// returns may be older than the table: like everything kept, it counts only if its rows still match.
type keptAhead struct {
	mu   sync.Mutex
	part map[time.Duration]keptPart
}

type keptPart struct {
	from, to time.Time
	kept     map[int64]keptData
}

// readAhead is how many slots or hours are read at a time, some 4 kB each.
const readAhead = 32

func (a *keptAhead) read(scope trafficScope, start time.Time, length time.Duration) (keptData, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	part := a.part[length]
	if start.Before(part.from) || !start.Before(part.to) {
		part = keptPart{from: start, to: start.Add(readAhead * length)}
		var err error
		if part.kept, err = readKeptRange(scope, part.from, part.to, length); err != nil {
			return keptData{}, err
		}
		if a.part == nil {
			a.part = map[time.Duration]keptPart{}
		}
		a.part[length] = part
	}
	return part.kept[start.Unix()], nil
}

// pieceDecoder is a decoder that has already read the types of a kept piece. Those come first in every
// piece and take longer to prepare for than the counts to read.
type pieceDecoder struct {
	from *bytes.Reader
	gob  *gob.Decoder
}

var pieceDecoders sync.Map // the bytes describing the types -> *sync.Pool of *pieceDecoder

// decodePiece decodes a kept piece into a pointer to an empty one.
func decodePiece(data []byte, into any) bool {
	types := typesLength(data)
	entry, ok := pieceDecoders.Load(string(data[:types]))
	if !ok {
		entry, _ = pieceDecoders.LoadOrStore(string(data[:types]), new(sync.Pool))
	}
	pool := entry.(*sync.Pool)
	decoder, ok := pool.Get().(*pieceDecoder)
	if ok {
		decoder.from.Reset(data[types:])
	} else {
		from := bytes.NewReader(data)
		decoder = &pieceDecoder{from, gob.NewDecoder(from)}
	}
	if decoder.gob.Decode(into) != nil {
		return false // it may be in the middle of something, so it is not used again
	}
	pool.Put(decoder)
	return true
}

// typesLength is how many bytes at the start of a gob stream describe types. The stream is a sequence of
// messages: a length, then a type id, which is negative if the message describes that type.
func typesLength(data []byte) int {
	for at := 0; ; {
		length, n := gobUint(data[at:])
		id, m := gobUint(data[min(at+n, len(data)):])
		if n == 0 || m == 0 || id&1 == 0 || length > uint64(len(data)-at-n) {
			return at
		}
		at += n + int(length)
	}
}

// gobUint reads an unsigned integer as gob writes it: a byte below 128, or the negated number of bytes
// that follow with the highest first. size is 0 if it is not there.
func gobUint(data []byte) (value uint64, size int) {
	if len(data) == 0 {
		return 0, 0
	}
	if data[0] < 128 {
		return uint64(data[0]), 1
	}
	size = 256 - int(data[0])
	if size > 8 || len(data) <= size {
		return 0, 0
	}
	for _, b := range data[1 : size+1] {
		value = value<<8 | uint64(b)
	}
	return value, size + 1
}
