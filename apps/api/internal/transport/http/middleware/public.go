package middleware

import (
	"net/http"
	"slices"
	"strings"

	chimiddleware "github.com/go-chi/chi/v5/middleware"
)

// publicPaths answer everybody alike, so that any page may read them and one copy in a
// cache serves all. A path stands for itself and what lies below it.
var publicPaths = []string{"/v1/surahs", "/v1/juz"}

func isPublic(path string) bool {
	return slices.ContainsFunc(publicPaths, func(p string) bool {
		return path == p || strings.HasPrefix(path, p+"/")
	})
}

// HeadOfPublic answers HEAD on a public path as GET would, without the body, for caches and
// for whoever only wants to know whether something changed.
func HeadOfPublic(next http.Handler) http.Handler {
	head := chimiddleware.GetHead(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isPublic(r.URL.Path) {
			head.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}
