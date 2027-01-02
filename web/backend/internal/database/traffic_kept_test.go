package database

import (
	"bytes"
	"encoding/gob"
	"math"
	"math/rand/v2"
	"reflect"
	"slices"
	"testing"
	"time"
)

// A decoder is used again for the next piece. Nothing of the one before may show in it, and a piece that
// cannot be read must not spoil the ones after it.
func TestDecodePiece(t *testing.T) {
	encode := func(piece any) []byte {
		var b bytes.Buffer
		if err := gob.NewEncoder(&b).Encode(piece); err != nil {
			t.Fatal(err)
		}
		return b.Bytes()
	}
	full := requestPiece{Count: 300, Errors: 2, Classes: [4]int{298, 0, 0, 2}, Durations: []int32{5, 300},
		Endpoints: []groupPart{{Key: math.MaxUint64, First: 1, Last: 1 << 40, Count: 300, Durations: []int32{5, 300}}}, Failures: []groupPart{{Key: 7, LastAt: -1, Count: 2}}}
	few := requestPiece{Count: 1}
	for round := range 3 {
		for _, want := range []requestPiece{full, few} {
			var got requestPiece
			if !decodePiece(encode(want), &got) || !reflect.DeepEqual(got, want) {
				t.Fatalf("round %d: %+v, want %+v", round, got, want)
			}
		}
		logs := logPiece{"error": 3, "info": 400}
		var got logPiece
		if !decodePiece(encode(logs), &got) || !reflect.DeepEqual(got, logs) {
			t.Fatalf("round %d: %v, want %v", round, got, logs)
		}
		data := encode(full)
		for end := range data {
			var broken requestPiece
			if decodePiece(data[:end], &broken) {
				t.Fatalf("the first %d of %d bytes were read as a piece", end, len(data))
			}
		}
	}
}

// What is read ahead is what is kept of each slot and of no other app, also across the end of a part.
func TestKeptAhead(t *testing.T) {
	if err := Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = Close() })
	scope := trafficScope{source: "logs", serviceID: "a"}
	start := time.Unix(1_800_000_000, 0).UTC().Truncate(time.Hour)
	for i := range 3 * readAhead {
		if i%5 == 0 {
			continue // nothing is kept of some
		}
		for n, app := range []string{"a", "b"} {
			if _, err := DB.Exec(`INSERT INTO traffic_slots VALUES ('logs', ?, '', '', ?, ?, 1, 'x')`, app, start.Add(time.Duration(i)*slotLength).Unix(), i+1000*n); err != nil {
				t.Fatal(err)
			}
		}
	}
	var ahead keptAhead
	for i := 3; i < 3*readAhead; i++ {
		at := start.Add(time.Duration(i) * slotLength)
		got, err := ahead.read(scope, at, slotLength)
		if err != nil {
			t.Fatal(err)
		}
		want, err := readKept(scope, at, slotLength)
		if err != nil || !reflect.DeepEqual(got, want) || (got.data == nil) != (i%5 == 0) || got.data != nil && got.rows != int64(i) {
			t.Fatalf("slot %d: %+v, want %+v (%v)", i, got, want, err)
		}
	}
}

func TestPercentilesOfRoundedAndExactDurations(t *testing.T) {
	last := int32(-1)
	for i := range roundedDurations {
		ms := roundedAt(i)
		if ms <= last || roundedIndex(ms) != i || roundDuration(int(ms)) != int(ms) {
			t.Fatalf("number %d is %d ms, after %d and back to %d", i, ms, last, roundedIndex(ms))
		}
		last = ms
	}
	random := rand.New(rand.NewPCG(1, 2))
	for range 200 {
		var all []int
		took := make([][]int32, 3)
		for range 1 + random.IntN(60) {
			ms := int32(1 + random.IntN(1<<(1+random.IntN(30))))
			if random.IntN(2) == 0 {
				ms = int32(min(roundDuration(int(ms)), math.MaxInt32))
			}
			n := 1 + random.IntN(4)
			i := random.IntN(len(took))
			took[i] = append(took[i], ms, int32(n))
			all = append(all, slices.Repeat([]int{int(ms)}, n)...)
		}
		slices.Sort(all)
		got, timed := percentiles(took, 50, 95, 99)
		for i, p := range []int{50, 95, 99} {
			if want := all[(p*len(all)+99)/100-1]; got[i] != want || timed != len(all) {
				t.Fatalf("p%d = %d of %d, want %d of %d", p, got[i], timed, want, len(all))
			}
		}
	}
}
