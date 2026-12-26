package telemetrygateway

import (
	"bytes"
	"compress/gzip"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/aiturn/everyup/agent/internal/webclient"
)

func gzipped(data []byte) []byte {
	var out bytes.Buffer
	writer := gzip.NewWriter(&out)
	_, _ = writer.Write(data)
	_ = writer.Close()
	return out.Bytes()
}

func TestServerReadsGzip(t *testing.T) {
	traces := marshalTraces(t, appResource("checkout"))
	for _, test := range []struct {
		name, encoding string
		body           []byte
		want           int
	}{
		{"gzip", "gzip", gzipped(traces), http.StatusOK},
		{"identity", "identity", traces, http.StatusOK},
		{"not gzip", "gzip", traces, http.StatusBadRequest},
		{"small file, large content", "gzip", gzipped(make([]byte, maxBodySize+1)), http.StatusRequestEntityTooLarge},
		{"other encoding", "zstd", traces, http.StatusUnsupportedMediaType},
	} {
		for _, signal := range []string{"traces", "logs", "metrics"} {
			forwarder := &recordingForwarder{}
			req := httptest.NewRequest(http.MethodPost, "/v1/"+signal, bytes.NewReader(test.body))
			req.Header.Set("Content-Type", "application/x-protobuf")
			req.Header.Set("Content-Encoding", test.encoding)
			resp := httptest.NewRecorder()
			New(":0", forwarder, nil, nil, nil).handleOTLP(signal)(resp, req)
			if resp.Code != test.want {
				t.Fatalf("%s %s: status = %d, want %d", test.name, signal, resp.Code, test.want)
			}
			if test.want == http.StatusOK && !bytes.Equal(forwarder.body, traces) {
				t.Fatalf("%s %s: forwarded %d bytes, want the %d uncompressed ones", test.name, signal, len(forwarder.body), len(traces))
			}
		}
	}
}

type failingForwarder struct{ err error }

func (f failingForwarder) ForwardOTLPProtobuf(context.Context, string, []byte) ([]byte, error) {
	return nil, f.err
}

// An OTLP sender resends after 502 and drops the data after 400, 413, 415 and 500.
func TestServerTellsSendersWhenNotToResend(t *testing.T) {
	for upstream, want := range map[int]int{400: 400, 413: 413, 415: 415, 500: 500, 401: 502, 429: 502, 503: 502} {
		err := fmt.Errorf("forward: %w", &webclient.StatusError{Code: upstream})
		req := httptest.NewRequest(http.MethodPost, "/v1/logs", bytes.NewReader([]byte{1}))
		req.Header.Set("Content-Type", "application/x-protobuf")
		resp := httptest.NewRecorder()
		New(":0", failingForwarder{err}, nil, nil, nil).handleOTLP("logs")(resp, req)
		if resp.Code != want {
			t.Errorf("Web answered %d: status = %d, want %d", upstream, resp.Code, want)
		}
	}
}
