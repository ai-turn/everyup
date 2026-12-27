package inventory

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"slices"
	"strings"
)

// The limits of one server's list. A server with 100 containers of 400 packages each stays below them.
const (
	maxField = 300
	MaxItems = 100_000

	unknownVersion = "알 수 없음"
)

var (
	ErrTooMany = errors.New("the list has too many lines")
	ErrFormat  = errors.New("every line is kind, name and version, separated by tabs")
)

// Item is one program in one place of the server.
type Item struct {
	Container string // key of the container, "" for the server itself
	Kind      string
	Name      string
	Version   string
	Source    string // source package, when its name differs
	Terms     string // what else it is searched by
	Main      bool   // shown before anyone searches
}

var sourceRPM = regexp.MustCompile(`^(.+)-[^-]+-[^-]+\.(no)?src\.rpm$`)

// Parse reads a server's whole list. A line is
//
//	kind <tab> name <tab> version [<tab> source package]
//
// and belongs to the server itself until a line "in <tab> container key [<tab> container key ...]" says
// which containers the lines after it belong to. A kind this version does not know is skipped. The digest
// is equal for equal lists, in whatever order they came.
func Parse(body []byte) (items []Item, digest string, err error) {
	places := []string{""}
	seen := map[Item]bool{}
	for line := range strings.Lines(string(body)) {
		line = strings.TrimRight(line, "\r\n")
		if strings.TrimSpace(line) == "" {
			continue
		}
		fields := strings.Split(line, "\t")
		for i := range fields {
			fields[i] = cleanField(fields[i])
		}
		if fields[0] == "in" {
			if places = slices.DeleteFunc(fields[1:], func(key string) bool { return key == "" }); len(places) == 0 {
				return nil, "", ErrFormat
			}
			continue
		}
		if len(fields) < 3 {
			return nil, "", ErrFormat
		}
		item := Item{Kind: fields[0], Name: fields[1], Version: fields[2]}
		switch item.Kind {
		case KindOS, KindKernel, KindProgram, KindImage, KindPackage:
			if item.Name == "" {
				continue
			}
			if item.Version == "" { // Windows lists such programs, and a program's files may not say
				item.Version = unknownVersion
			}
		case KindUnread:
			item.Name, item.Version = "", ""
		default:
			continue
		}
		if item.Kind == KindPackage && len(fields) > 3 {
			item.Source = fields[3]
			if match := sourceRPM.FindStringSubmatch(item.Source); match != nil {
				item.Source = match[1]
			}
			if item.Source == item.Name || item.Source == "(none)" {
				item.Source = ""
			}
		}
		for _, item.Container = range places {
			// The same package for a second architecture.
			key := item
			key.Source = ""
			if seen[key] {
				continue
			}
			if len(items) == MaxItems {
				return nil, "", ErrTooMany
			}
			seen[key] = true
			items = append(items, item)
		}
	}
	slices.SortFunc(items, func(a, b Item) int {
		return cmp.Or(cmp.Compare(a.Container, b.Container), cmp.Compare(a.Kind, b.Kind),
			cmp.Compare(a.Name, b.Name), cmp.Compare(a.Version, b.Version))
	})
	hash := sha256.New()
	hash.Write([]byte(rulesVersion))
	for start := 0; start < len(items); {
		end := start
		for ; end < len(items) && items[end].Container == items[start].Container; end++ {
			item := items[end]
			hash.Write([]byte("\n" + strings.Join([]string{item.Container, item.Kind, item.Name, item.Version, item.Source}, "\t")))
		}
		judge(items[start:end])
		start = end
	}
	return items, hex.EncodeToString(hash.Sum(nil)), nil
}

func cleanField(value string) string {
	value = strings.Map(func(r rune) rune {
		if r < ' ' || r == 0x7f {
			return -1
		}
		return r
	}, strings.ToValidUTF8(value, ""))
	value = strings.TrimSpace(value)
	if len(value) > maxField {
		value = strings.ToValidUTF8(value[:maxField], "")
	}
	return value
}
