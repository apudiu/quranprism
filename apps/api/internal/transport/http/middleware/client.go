package middleware

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"strings"
)

// Client is who sent the request, as far as the connection tells.
type Client struct {
	IP        netip.Addr // invalid when it is not known
	UserAgent string
}

// Addr is the address for a nullable column: nil when it is not known.
func (c Client) Addr() *netip.Addr {
	if !c.IP.IsValid() {
		return nil
	}
	return &c.IP
}

type clientKey struct{}

// ClientFromContext returns what RecordClient found out.
func ClientFromContext(ctx context.Context) Client {
	c, _ := ctx.Value(clientKey{}).(Client)
	return c
}

// RecordClient puts the Client of a request into its context.
//
// header names the one header that the proxy in front overwrites with the real
// address. Leave it empty without such a proxy: anybody can send the header, and
// a rate limit on an address that the caller chooses is none.
func RecordClient(header string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			c := Client{IP: clientIP(r, header), UserAgent: r.UserAgent()}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), clientKey{}, c)))
		})
	}
}

func clientIP(r *http.Request, header string) netip.Addr {
	if header != "" {
		// A list has the client first.
		first, _, _ := strings.Cut(r.Header.Get(header), ",")
		if ip := parseIP(strings.TrimSpace(first)); ip.IsValid() {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return parseIP(host)
}

// parseIP reads an address with or without a port. Some proxies add the port, and
// with it every connection would count as another client.
func parseIP(s string) netip.Addr {
	if ap, err := netip.ParseAddrPort(s); err == nil {
		return ap.Addr().Unmap()
	}
	ip, err := netip.ParseAddr(strings.Trim(s, "[]"))
	if err != nil {
		return netip.Addr{}
	}
	return ip.Unmap()
}
