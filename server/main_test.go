package main

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func squeezed(s string) []byte {
	var b bytes.Buffer
	z := gzip.NewWriter(&b)
	_, _ = z.Write([]byte(s))
	_ = z.Close()
	return b.Bytes()
}

func site(t *testing.T) http.Handler {
	t.Helper()
	files, err := load(fstest.MapFS{
		"index.html.gz":        {Data: squeezed("<h1>hello</h1>")},
		"index.html.br":        {Data: []byte("pretend brotli")},
		"world/tiles.bin":      {Data: []byte("0123456789")},
		"audio/radio.mp3":      {Data: []byte("sound")},
		"manifest.webmanifest": {Data: []byte("{}")},
		".keep":                {Data: nil},
	})
	if err != nil {
		t.Fatal(err)
	}
	return handler(files)
}

func ask(h http.Handler, method, url string, head map[string]string) *http.Response {
	r := httptest.NewRequest(method, url, nil)
	for k, v := range head {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w.Result()
}

func body(r *http.Response) string {
	b, _ := io.ReadAll(r.Body)
	return string(b)
}

func TestTheSmallestFormTheBrowserReads(t *testing.T) {
	h := site(t)
	for _, c := range []struct{ accept, coding, says string }{
		{"gzip, deflate, br, zstd", "br", "pretend brotli"},
		{"gzip, deflate", "gzip", string(squeezed("<h1>hello</h1>"))},
		{"gzip;q=1, br;q=0", "gzip", string(squeezed("<h1>hello</h1>"))},
		{"", "", "<h1>hello</h1>"},
	} {
		r := ask(h, "GET", "/", map[string]string{"Accept-Encoding": c.accept})
		if r.StatusCode != 200 || r.Header.Get("Content-Encoding") != c.coding || body(r) != c.says {
			t.Errorf("%q: %d %q", c.accept, r.StatusCode, r.Header.Get("Content-Encoding"))
		}
		if !strings.HasPrefix(r.Header.Get("Content-Type"), "text/html") {
			t.Errorf("%q: type %q", c.accept, r.Header.Get("Content-Type"))
		}
	}
}

func TestASecondVisitCostsAFewBytes(t *testing.T) {
	h := site(t)
	for _, u := range []string{"/", "/world/tiles.bin", "/audio/radio.mp3"} {
		tag := ask(h, "GET", u, map[string]string{"Accept-Encoding": "br"}).Header.Get("ETag")
		if tag == "" {
			t.Fatalf("%s has no tag", u)
		}
		if r := ask(h, "GET", u, map[string]string{"Accept-Encoding": "br", "If-None-Match": tag}); r.StatusCode != 304 {
			t.Errorf("%s: %d", u, r.StatusCode)
		}
	}
}

func TestPartsOfAFile(t *testing.T) {
	r := ask(site(t), "GET", "/world/tiles.bin", map[string]string{"Range": "bytes=2-4"})
	if r.StatusCode != 206 || body(r) != "234" {
		t.Errorf("%d", r.StatusCode)
	}
}

func TestNothingElse(t *testing.T) {
	h := site(t)
	for _, u := range []string{"/nope", "/.keep", "/../main.go", "/world/", "/world", "/index.html.gz", "/%2e%2e/main.go", "//etc/passwd"} {
		if r := ask(h, "GET", "http://x"+u, nil); r.StatusCode != 404 {
			t.Errorf("%s: %d", u, r.StatusCode)
		}
	}
	if r := ask(h, "POST", "/", nil); r.StatusCode != 405 {
		t.Errorf("POST: %d", r.StatusCode)
	}
	if r := ask(h, "HEAD", "/world/tiles.bin", nil); r.StatusCode != 200 || body(r) != "" || r.ContentLength != 10 {
		t.Errorf("HEAD: %d, %d bytes", r.StatusCode, r.ContentLength)
	}
}

func TestHealth(t *testing.T) {
	if r := ask(site(t), "GET", "/healthz", nil); r.StatusCode != 200 || !strings.HasPrefix(body(r), "ok ") {
		t.Errorf("%d", r.StatusCode)
	}
}
