// Unable's web server: hands out the game, which is built into it, and nothing else. It keeps no state and writes no files.
package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path"
	"strings"
	"syscall"
	"time"
)

//go:embed all:web
var built embed.FS

var version = "dev"

var types = map[string]string{
	".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
	".json": "application/json", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm",
	".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".mp3": "audio/mpeg", ".txt": "text/plain; charset=utf-8",
}

// One file, in each form it was built in.
type file struct {
	kind, tag    string
	raw, gz, brt []byte
}

// load reads everything once. A file that was compressed at build time comes as name.gz and name.br without the plain one.
func load(web fs.FS) (map[string]*file, error) {
	files := map[string]*file{}
	err := fs.WalkDir(web, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || path.Base(p)[0] == '.' {
			return err
		}
		b, err := fs.ReadFile(web, p)
		if err != nil {
			return err
		}
		ext := path.Ext(p)
		name := p
		if ext == ".gz" || ext == ".br" {
			name = strings.TrimSuffix(p, ext)
		}
		f := files[name]
		if f == nil {
			f = &file{kind: types[path.Ext(name)]}
			if f.kind == "" {
				f.kind = "application/octet-stream"
			}
			files[name] = f
		}
		switch ext {
		case ".gz":
			f.gz = b
		case ".br":
			f.brt = b
		default:
			f.raw = b
		}
		return nil
	})
	for _, f := range files {
		b := f.raw
		if b == nil {
			b = f.gz
		}
		sum := sha256.Sum256(b)
		f.tag = base64.RawURLEncoding.EncodeToString(sum[:12])
	}
	return files, err
}

// takes says whether the browser can read an encoding. Anything it refuses with q=0 it can't.
func takes(header, name string) bool {
	for _, part := range strings.Split(header, ",") {
		what, q, _ := strings.Cut(strings.TrimSpace(part), ";")
		if strings.EqualFold(strings.TrimSpace(what), name) {
			q = strings.ReplaceAll(q, " ", "")
			return q != "q=0" && q != "q=0.0" && q != "q=0.00" && q != "q=0.000"
		}
	}
	return false
}

func handler(files map[string]*file) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			h.Set("Allow", "GET, HEAD")
			http.Error(w, "GET or HEAD", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "healthz" {
			h.Set("Content-Type", "text/plain; charset=utf-8")
			h.Set("Cache-Control", "no-store")
			fmt.Fprintf(w, "ok %s\n", version)
			return
		}
		if name == "" {
			name = "index.html"
		}
		f := files[name]
		if f == nil {
			http.NotFound(w, r)
			return
		}
		h.Set("Content-Type", f.kind)
		// Asked about on every visit and answered with "same as before" in a few bytes, so an update is never half old.
		h.Set("Cache-Control", "no-cache")
		h.Set("Vary", "Accept-Encoding")
		accept := r.Header.Get("Accept-Encoding")
		body, tag := f.raw, f.tag
		switch {
		case f.brt != nil && takes(accept, "br"):
			h.Set("Content-Encoding", "br")
			body, tag = f.brt, tag+"-br"
		case f.gz != nil && (f.raw == nil || takes(accept, "gzip")):
			if takes(accept, "gzip") {
				h.Set("Content-Encoding", "gzip")
				body, tag = f.gz, tag+"-gz"
			} else {
				b, err := plain(f.gz)
				if err != nil {
					http.Error(w, "damaged", http.StatusInternalServerError)
					return
				}
				body = b
			}
		}
		h.Set("ETag", `"`+tag+`"`)
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(body))
	})
}

func plain(gz []byte) ([]byte, error) {
	z, err := gzip.NewReader(bytes.NewReader(gz))
	if err != nil {
		return nil, err
	}
	return io.ReadAll(z)
}

func main() {
	log.SetFlags(log.LstdFlags | log.LUTC)
	port := os.Getenv("PORT")
	if port == "" {
		port = "1549"
	}
	if len(os.Args) > 1 && os.Args[1] == "check" {
		// The container's health check: the image has no shell to do it with.
		c := http.Client{Timeout: 4 * time.Second}
		r, err := c.Get("http://127.0.0.1:" + port + "/healthz")
		if err != nil || r.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
	web, err := fs.Sub(built, "web")
	if err != nil {
		log.Fatal(err)
	}
	files, err := load(web)
	if err != nil {
		log.Fatal(err)
	}
	if files["index.html"] == nil {
		log.Fatal("this server was built without the game: npm run build && npm run server:web first")
	}
	s := &http.Server{Addr: ":" + port, Handler: handler(files), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 16 << 10}
	stop, done := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer done()
	go func() {
		<-stop.Done()
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = s.Shutdown(c)
	}()
	log.Printf("Unable %s on port %s, %d files", version, port, len(files))
	if err := s.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
