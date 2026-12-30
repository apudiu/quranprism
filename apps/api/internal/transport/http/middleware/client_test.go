package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRecordClient(t *testing.T) {
	for name, tc := range map[string]struct {
		header, sent, remote, want string
	}{
		"the connection":              {"", "", "203.0.113.7:5000", "203.0.113.7"},
		"a header nobody vouches for": {"", "198.51.100.1", "203.0.113.7:5000", "203.0.113.7"},
		"the proxy's header":          {"X-Real", "198.51.100.1", "10.0.0.1:5000", "198.51.100.1"},
		"a list":                      {"X-Real", "198.51.100.1, 10.0.0.9", "10.0.0.1:5000", "198.51.100.1"},
		"with a port":                 {"X-Real", "198.51.100.1:4711", "10.0.0.1:5000", "198.51.100.1"},
		"IPv6":                        {"X-Real", "[2001:db8::1]:4711", "10.0.0.1:5000", "2001:db8::1"},
		"IPv4 in IPv6":                {"", "", "[::ffff:203.0.113.7]:5000", "203.0.113.7"},
		"nonsense in the header":      {"X-Real", "nobody", "10.0.0.1:5000", "10.0.0.1"},
		"nothing":                     {"", "", "", "anon"},
	} {
		t.Run(name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/", nil)
			r.RemoteAddr = tc.remote
			if tc.sent != "" {
				r.Header.Set("X-Real", tc.sent)
				r.Header.Set("X-Forwarded-For", tc.sent)
			}
			var got string
			RecordClient(tc.header)(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
				got = IPKeyFunc(r)
			})).ServeHTTP(httptest.NewRecorder(), r)
			if got != tc.want {
				t.Errorf("got %q, want %q", got, tc.want)
			}
		})
	}
}
