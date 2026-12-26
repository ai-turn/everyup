package discovery

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestDockerLogStreamCanOutliveControlRequestTimeout(t *testing.T) {
	docker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = fmt.Fprintln(w, "2026-09-12T00:00:01Z first")
		w.(http.Flusher).Flush()
		time.Sleep(60 * time.Millisecond)
		_, _ = fmt.Fprintln(w, "2026-09-12T00:00:02Z second")
	}))
	defer docker.Close()
	c := NewDockerClient("tcp://"+strings.TrimPrefix(docker.URL, "http://"), 20*time.Millisecond)
	count := 0
	if err := c.ReadLogsSince(t.Context(), "one", time.Time{}, 100, func(DockerLogLine) error { count++; return nil }); err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("read %d of 2 streamed logs", count)
	}
}

func TestIncrementalLogsNotLimitedToTail(t *testing.T) {
	c := NewDockerClient("", time.Second)
	c.logsClient.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		count := 150
		if r.URL.Query().Get("tail") != "all" {
			count = 100
		}
		var body strings.Builder
		for i := 0; i < count; i++ {
			fmt.Fprintf(&body, "2026-09-12T00:00:01Z line%d\n", i)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body.String()))}, nil
	})
	count := 0
	err := c.ReadLogsSince(t.Context(), "one", time.Now().Add(-time.Minute), 100, func(DockerLogLine) error { count++; return nil })
	if err != nil {
		t.Fatal(err)
	}
	if count != 150 {
		t.Fatalf("read %d of 150 incremental logs", count)
	}
}

// Docker's answers for a log file with damaged records, as seen on ext4 after a power cut: a read
// stops at the first damaged record it meets, and reports success.
func TestLogsContinuePastDamagedRecords(t *testing.T) {
	start := time.Date(2026, 9, 12, 0, 0, 0, 0, time.UTC)
	at := func(i int) time.Time { return start.Add(time.Duration(i) * 100 * time.Millisecond) }
	for _, tc := range []struct {
		name        string
		damaged     []int
		since       int
		first, last int
		skipped     int // the damaged record itself
	}{
		{"intact", nil, 400, 401, 999, 0},
		{"first read after the power cut", []int{300}, 299, 301, 999, 0},
		{"later reads", []int{300}, 950, 951, 999, 0},
		{"nothing new", []int{300}, 999, 0, -1, 0},
		{"two power cuts", []int{300, 700}, 650, 651, 999, 700},
	} {
		t.Run(tc.name, func(t *testing.T) {
			damaged := map[int]bool{}
			for _, i := range tc.damaged {
				damaged[i] = true
			}
			c := NewDockerClient("", time.Second)
			requests := 0
			c.logsClient.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
				requests++
				from := 0
				if n, err := strconv.Atoi(r.URL.Query().Get("tail")); err == nil {
					from = max(0, 1000-n)
				}
				since, _ := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
				var body strings.Builder
				for i := from; i < 1000 && !damaged[i]; i++ {
					if at(i).Unix() >= since {
						fmt.Fprintf(&body, "%s %d\n", at(i).Format(time.RFC3339Nano), i)
					}
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body.String()))}, nil
			})
			var got []string
			since := at(tc.since)
			for range 2 { // as the agent polls: each read starts at the last line of the one before
				from := since
				err := c.ReadLogsSince(t.Context(), "one", from, 100, func(line DockerLogLine) error {
					if line.Time.After(from) {
						got, since = append(got, line.Message), line.Time
					}
					return nil
				})
				if err != nil {
					t.Fatal(err)
				}
			}
			var want []string
			for i := tc.first; i <= tc.last; i++ {
				if i != tc.skipped {
					want = append(want, strconv.Itoa(i))
				}
			}
			if !slices.Equal(got, want) {
				t.Fatalf("got %d lines, want %d: %v", len(got), len(want), got)
			}
			if requests > 40 {
				t.Fatalf("%d requests", requests)
			}
		})
	}
}

func TestDockerLogStreamBeyondFourMiB(t *testing.T) {
	var stream bytes.Buffer
	for i := 0; i < 700; i++ {
		line := fmt.Sprintf("2026-09-12T00:00:01Z %s-%d\n", strings.Repeat("a", 8192), i)
		writeLogFrame(&stream, []byte(line))
	}
	count := 0
	err := readDockerLogs(&stream, func(line DockerLogLine) error {
		count++
		if line.Time.IsZero() {
			t.Error("lost timestamp")
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if count != 700 {
		t.Fatalf("read %d of 700 logs", count)
	}
}

func TestDockerLogStreamFrameBoundaries(t *testing.T) {
	var stream bytes.Buffer
	writeLogFrame(&stream, []byte("2026-09-12T00:00:01Z hel"))
	writeLogFrame(&stream, []byte("lo\n2026-09-12T00:00:02Z world\n"))
	var messages []string
	if err := readDockerLogs(&stream, func(line DockerLogLine) error { messages = append(messages, line.Message); return nil }); err != nil {
		t.Fatal(err)
	}
	if strings.Join(messages, ",") != "hello,world" {
		t.Fatalf("messages=%v", messages)
	}
}

func TestDockerLogStreamRejectsIncompleteFrame(t *testing.T) {
	var stream bytes.Buffer
	writeLogFrame(&stream, []byte("2026-09-12T00:00:01Z incomplete\n"))
	data := stream.Bytes()
	count := 0
	err := readDockerLogs(bytes.NewReader(data[:len(data)-5]), func(DockerLogLine) error { count++; return nil })
	if err == nil || count != 0 {
		t.Fatalf("incomplete frame: count=%d err=%v", count, err)
	}
}

func TestDockerLogStreamDrainsOversizedLine(t *testing.T) {
	input := "2026-09-12T00:00:01Z " + strings.Repeat("x", 2<<20) + "\n2026-09-12T00:00:02Z next\n"
	var messages []string
	if err := readDockerLogs(strings.NewReader(input), func(line DockerLogLine) error { messages = append(messages, line.Message); return nil }); err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 || len(messages[0]) > 64<<10 || messages[1] != "next" {
		t.Fatal("oversized record corrupted following line")
	}
}

func writeLogFrame(buffer *bytes.Buffer, payload []byte) {
	var header [8]byte
	header[0] = 1
	binary.BigEndian.PutUint32(header[4:], uint32(len(payload)))
	buffer.Write(header[:])
	buffer.Write(payload)
}
