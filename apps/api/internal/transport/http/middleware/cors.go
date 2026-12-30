package middleware

import (
	"net/http"
	"slices"
	"strings"
)

// publicPaths answer everybody alike, so that any page may read them and one copy in a
// cache serves all. A path stands for itself and what lies below it.
var publicPaths = []string{"/v1/surahs", "/v1/juz"}

func isPublic(path string) bool {
	return slices.ContainsFunc(publicPaths, func(p string) bool {
		return path == p || strings.HasPrefix(path, p+"/")
	})
}

// CORS lets the listed origins, which are our own apps, call the API with
// credentials, so that the refresh cookie flows. Public paths are open to every origin
// and take no credentials.
func CORS(origins []string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			origin := r.Header.Get("Origin")
			switch {
			case isPublic(r.URL.Path):
				h.Set("Access-Control-Allow-Origin", "*")
				h.Set("Access-Control-Expose-Headers", "ETag, Retry-After")
			case slices.Contains(origins, origin):
				h.Set("Vary", "Origin")
				h.Set("Access-Control-Allow-Origin", origin)
				h.Set("Access-Control-Allow-Credentials", "true")
				// Without this a page on another origin does not see the header.
				h.Set("Access-Control-Expose-Headers", "Retry-After")
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
				h.Set("Access-Control-Max-Age", "600")
			default:
				h.Set("Vary", "Origin")
			}
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
