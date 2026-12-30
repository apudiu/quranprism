package content

import (
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
)

// Surah is what the API tells about a Surah (CON-2).
type Surah struct {
	ID              int16   `json:"id" example:"2" doc:"Its place in the Mushaf, 1 to 114."`
	NameArabic      string  `json:"name_arabic"`
	Name            string  `json:"name" example:"Al-Baqarah" doc:"The Arabic name in Latin letters."`
	Meaning         string  `json:"meaning" example:"The Cow" doc:"What the name means, in the language asked for."`
	MeaningReviewed bool    `json:"meaning_reviewed" doc:"Whether somebody who speaks the language has confirmed the meaning."`
	RevelationPlace string  `json:"revelation_place" enum:"makkah,madinah"`
	RevelationOrder int16   `json:"revelation_order" doc:"Its place in the order of revelation, 1 to 114."`
	AyahCount       int16   `json:"ayah_count"`
	BismillahPrefix bool    `json:"bismillah_prefix" doc:"Whether a Bismillah stands before Ayah 1 as an item of its own. False for Surah 1, where it is Ayah 1, and for Surah 9, which has none."`
	Bismillah       *string `json:"bismillah" doc:"That Bismillah as this Surah has it, since not all are written alike. Null when there is none."`
}

func surahOf(r sqlcdb.GetSurahRow) Surah {
	return Surah{
		ID: r.ID, NameArabic: r.NameArabic, Name: r.Name, Meaning: r.Meaning, MeaningReviewed: r.MeaningReviewed,
		RevelationPlace: r.RevelationPlace, RevelationOrder: r.RevelationOrder, AyahCount: r.AyahCount,
		BismillahPrefix: r.Bismillah != nil, Bismillah: r.Bismillah,
	}
}

// Ayah is one verse with its Arabic text.
type Ayah struct {
	Surah       int16   `json:"surah"`
	Number      int16   `json:"number" doc:"Its number in the Surah."`
	Ordinal     int16   `json:"ordinal" doc:"Its number in the whole Quran, 1 to 6236. For ranges and sorting only."`
	Text        string  `json:"text" doc:"Tanzil Uthmani 1.1. To be shown as it is, never changed."`
	Juz         int16   `json:"juz" doc:"1 to 30"`
	Hizb        int16   `json:"hizb" doc:"1 to 60"`
	HizbQuarter int16   `json:"hizb_quarter" doc:"1 to 240"`
	Sajdah      *Sajdah `json:"sajdah" doc:"Null where there is none."`
}

// Sajdah says that a prostration is marked at an Ayah. It gives no ruling (CON-6).
type Sajdah struct {
	NotCountedBy []string `json:"not_counted_by" enum:"hanafi,maliki,shafii,hanbali" doc:"The schools of law of which our source says that they do not count this one. Others may differ too."`
	Reviewed     bool     `json:"reviewed" doc:"Whether a scholar has confirmed this."`
}

func ayahOf(r sqlcdb.ListAyahsOfSurahRow) Ayah {
	a := Ayah{
		Surah: r.SurahID, Number: r.Number, Ordinal: r.Ordinal, Text: r.Text,
		Juz: r.Juz, Hizb: r.Hizb, HizbQuarter: r.HizbQuarter,
	}
	if r.IsSajdah {
		a.Sajdah = &Sajdah{NotCountedBy: r.NotCountedBy, Reviewed: r.SajdahReviewed}
	}
	return a
}

// Juz is one of the thirty parts, with the Ayahs it begins and ends with.
type Juz struct {
	Number    int16 `json:"number"`
	SurahFrom int16 `json:"surah_from"`
	AyahFrom  int16 `json:"ayah_from"`
	SurahTo   int16 `json:"surah_to"`
	AyahTo    int16 `json:"ayah_to"`
	AyahCount int16 `json:"ayah_count"`
}

// ArabicCredit is the credit that goes with the text wherever it is shown (CON-10).
type ArabicCredit struct {
	Name    string `json:"name" example:"Tanzil Project"`
	URL     string `json:"url" format:"uri" example:"https://tanzil.net"`
	Version string `json:"version" example:"Uthmani, 1.1"`
	License string `json:"license"`
}

var credit = ArabicCredit{
	Name: "Tanzil Project", URL: "https://tanzil.net", Version: "Uthmani, " + Version, License: "CC BY 3.0",
}

// SurahList, AyahList and JuzList are whole lists: they never grow, so there are no pages.
type (
	SurahList struct {
		Items []Surah `json:"items"`
	}
	AyahList struct {
		Bismillah *string      `json:"bismillah" doc:"What stands before Ayah 1 as an item of its own. Null for Surahs 1 and 9."`
		Items     []Ayah       `json:"items"`
		Source    ArabicCredit `json:"source"`
	}
	JuzList struct {
		Items []Juz `json:"items"`
	}
)
