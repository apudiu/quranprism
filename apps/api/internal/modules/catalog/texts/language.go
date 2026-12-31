package texts

import (
	"fmt"
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/text/language"
)

var markup = regexp.MustCompile(`</?[A-Za-z][^<>]{0,200}>|<!--|&(?:[A-Za-z]{2,8}|#\d{1,7}|#[xX][0-9A-Fa-f]{1,6});|\*\*|__|\]\(https?:`)

// Language is that of the Edition.
type Language struct {
	Tag     string
	English string // its English name
}

// The scripts of the languages that have letters of their own. Whatever else a language is
// written in, no look at its script is taken.
var scripts = map[string][]*unicode.RangeTable{
	"Latn": {unicode.Latin}, "Arab": {unicode.Arabic}, "Beng": {unicode.Bengali}, "Hans": {unicode.Han}, "Hant": {unicode.Han},
	"Cyrl": {unicode.Cyrillic}, "Deva": {unicode.Devanagari}, "Taml": {unicode.Tamil}, "Grek": {unicode.Greek}, "Hebr": {unicode.Hebrew},
	"Jpan": {unicode.Han, unicode.Hiragana, unicode.Katakana}, "Kore": {unicode.Hangul, unicode.Han}, "Thai": {unicode.Thai},
	"Telu": {unicode.Telugu}, "Mlym": {unicode.Malayalam}, "Knda": {unicode.Kannada}, "Gujr": {unicode.Gujarati}, "Guru": {unicode.Gurmukhi},
	"Sinh": {unicode.Sinhala}, "Khmr": {unicode.Khmer}, "Mymr": {unicode.Myanmar}, "Ethi": {unicode.Ethiopic}, "Geor": {unicode.Georgian},
	"Armn": {unicode.Armenian},
}

// scriptOf names the scripts whose letters are taken for one another, and no others.
func scriptOf(r rune) string {
	switch {
	case unicode.Is(unicode.Latin, r):
		return "Latn"
	case unicode.Is(unicode.Cyrillic, r):
		return "Cyrl"
	case unicode.Is(unicode.Greek, r):
		return "Grek"
	}
	return ""
}

// Small words that stand in nearly every sentence, for languages that share a script.
var smallWords = map[string]string{
	"en": "the of and to in is that they for you", "fr": "le la les de et des du qui que est", "es": "el la los de y que en del por se",
	"de": "der die das und ist zu den sie nicht ein", "pt": "o a os de e que do da em não", "it": "il la di e che non per i del gli",
	"nl": "de het een en van is dat zij niet te", "tr": "ve bir bu için o ki da de onlar ile", "id": "dan yang di kepada itu dari untuk dengan mereka orang",
	"fa": "و در به از که را این آن است شما", "ar": "من في على إلى الذي إن ما لا هو الله", "ur": "اور کے کی میں سے ہے کو کا نے وہ",
}

const lookAt = 400 // Ayahs that are enough to know a language

// findLanguage compares what the file says, its letters and its small words with the
// language of the Edition.
func findLanguage(rows []Row, about AboutFile, l Language) *Finding {
	var why []string
	tag, err := language.Parse(l.Tag)
	if err != nil {
		return nil
	}
	if about.Language != "" && !sameLanguage(about.Language, l, tag) {
		why = append(why, "named")
	}
	step := max(1, len(rows)/lookAt)
	in, all := 0, 0
	counts := map[string]int{}
	script, _ := tag.Script()
	for i := 0; i < len(rows); i += step {
		for w := range strings.FieldsFuncSeq(strings.ToLower(rows[i].Text), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsMark(r) }) {
			counts[w]++
		}
		for _, r := range rows[i].Text {
			if unicode.IsLetter(r) {
				if all++; unicode.IsOneOf(scripts[script.String()], r) {
					in++
				}
			}
		}
	}
	if scripts[script.String()] != nil && in*2 < all {
		why = append(why, "script")
	}
	base, _ := tag.Base()
	if own, known := smallWords[base.String()]; known {
		score := func(words string) (n int) {
			for _, w := range strings.Fields(words) {
				n += counts[w]
			}
			return n
		}
		mine := score(own)
		for other, words := range smallWords {
			if n := score(words); other != base.String() && n > 20 && n > mine*3/2 {
				why = append(why, "words")
				break
			}
		}
	}
	if len(why) == 0 {
		return nil
	}
	return &Finding{Kind: FindLanguage, Details: FindingDetails{
		Answers: []string{AnswerAccept}, Why: why, About: &about, Expected: fmt.Sprintf("%s (%s)", l.English, l.Tag),
	}}
}

func sameLanguage(said string, l Language, tag language.Tag) bool {
	if strings.EqualFold(said, l.English) || strings.EqualFold(said, l.Tag) {
		return true
	}
	if t, err := language.Parse(said); err == nil {
		a, _ := t.Base()
		b, _ := tag.Base()
		return a == b
	}
	return false
}
