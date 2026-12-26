package main

import ("fmt"; "net/http"; "strings"; "os")

func main() {
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/missing") { w.WriteHeader(404) }
		if strings.HasPrefix(r.URL.Path, "/boom") { w.WriteHeader(500) }
		fmt.Fprint(w, os.Getenv("WHO"))
	})
	http.ListenAndServe(":8080", nil)
}
