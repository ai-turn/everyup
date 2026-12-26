package discovery

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strconv"
	"time"
)

// A longer backlog behind a damaged spot loses its oldest lines.
const maxDamagedTail = 1 << 20

var errLogsMoved = errors.New("docker log grew while it was read")

// readPastDamage delivers the lines after since that Docker's own since filter cannot reach. A power
// cut can leave zeros or half a record in the container's log file (ext4 does). Docker reads the file
// from the start and stops there without an error, so every later read is empty until the file is
// rotated. Reading from the end works as long as the tail does not cross the damaged spot, so this
// looks for the longest such tail that is needed. found is false when there is nothing after since.
func (c *DockerClient) readPastDamage(ctx context.Context, containerID string, since time.Time, visit func(DockerLogLine) error) (found bool, err error) {
	// newer: the tail ends after since, so it did not stop at the damaged spot. complete: it also starts before.
	probe := func(tail int) (newer, complete bool, err error) {
		first := true
		err = c.requestLogs(ctx, containerID, url.Values{"tail": {strconv.Itoa(tail)}}, func(line DockerLogLine) error {
			complete = complete || first && line.Time.Before(since)
			first = false
			newer = newer || line.Time.After(since)
			return nil
		})
		return newer, complete, err
	}
	newer, complete, err := probe(1)
	if err != nil || !newer {
		return false, err
	}
	good, bad := 1, 0
	for !complete && bad == 0 && good < maxDamagedTail {
		if newer, complete, err = probe(good * 2); err != nil {
			return true, err
		}
		if newer {
			good *= 2
		} else {
			bad, complete = good*2, false
		}
	}
	for !complete && bad-good > 1 {
		middle := (good + bad) / 2
		if newer, complete, err = probe(middle); err != nil {
			return true, err
		}
		if newer {
			good = middle
		} else {
			bad, complete = middle, false
		}
	}
	first := true
	err = c.requestLogs(ctx, containerID, url.Values{"tail": {strconv.Itoa(good)}}, func(line DockerLogLine) error {
		if first && complete && !line.Time.Before(since) {
			return errLogsMoved // new lines pushed the oldest ones out of the tail; the next read starts over
		}
		first = false
		if !line.Time.After(since) {
			return nil
		}
		return visit(line)
	})
	if errors.Is(err, errLogsMoved) {
		return true, nil
	}
	return true, err
}

// Docker multiplexes non-TTY stdout/stderr using eight-byte frame headers.
// Decode incrementally rather than cutting the HTTP body in the middle of a
// frame. A truncated frame is an error and must never advance the log cursor.
type dockerStreamReader struct {
	r         *bufio.Reader
	remaining uint32
}

func (r *dockerStreamReader) Read(p []byte) (int, error) {
	for r.remaining == 0 {
		var header [8]byte
		if _, err := io.ReadFull(r.r, header[:]); err != nil {
			return 0, err
		}
		if (header[0] != 1 && header[0] != 2) || header[1] != 0 || header[2] != 0 || header[3] != 0 {
			return 0, fmt.Errorf("invalid Docker log frame")
		}
		r.remaining = binary.BigEndian.Uint32(header[4:])
	}
	if uint64(len(p)) > uint64(r.remaining) {
		p = p[:int(r.remaining)]
	}
	n, err := r.r.Read(p)
	r.remaining -= uint32(n)
	if err == io.EOF && r.remaining > 0 {
		err = io.ErrUnexpectedEOF
	}
	return n, err
}

func readDockerLogs(source io.Reader, visit func(DockerLogLine) error) error {
	buffered := bufio.NewReader(source)
	var decoded io.Reader = buffered
	if prefix, _ := buffered.Peek(4); len(prefix) == 4 && (prefix[0] == 1 || prefix[0] == 2) && prefix[1] == 0 && prefix[2] == 0 && prefix[3] == 0 {
		decoded = &dockerStreamReader{r: buffered}
	}
	reader := bufio.NewReader(decoded)
	// Retain a bounded prefix, including the Docker timestamp. Drain the rest
	// of an oversized line before handing it off; the agent caps the log body.
	const maxPrefix = 64 << 10
	line := make([]byte, 0, 8192)
	for {
		part, err := reader.ReadSlice('\n')
		keep := min(len(part), maxPrefix-len(line))
		line = append(line, part[:keep]...)
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil && err != io.EOF {
			return fmt.Errorf("read Docker log: %w", err)
		}
		if len(line) > 0 {
			for _, entry := range parseDockerLogLines(line) {
				if err := visit(entry); err != nil {
					return err
				}
			}
		}
		line = line[:0]
		if err == io.EOF {
			return nil
		}
	}
}
