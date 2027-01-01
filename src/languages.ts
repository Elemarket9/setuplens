export interface LanguageOption {
  name: string;
  nativeName: string;
  region: string;
  speechLocale: string;
}

export const WORLD_LANGUAGES: LanguageOption[] = [
  // Global & Widely Spoken
  { name: "English", nativeName: "English", region: "Global", speechLocale: "en-US" },
  { name: "French", nativeName: "Français", region: "Global", speechLocale: "fr-FR" },
  { name: "Spanish", nativeName: "Español", region: "Global", speechLocale: "es-ES" },
  { name: "Portuguese", nativeName: "Português", region: "Global", speechLocale: "pt-BR" },
  { name: "Arabic", nativeName: "العربية", region: "Global", speechLocale: "ar-SA" },
  { name: "Mandarin Chinese", nativeName: "中文 (普通话)", region: "Global", speechLocale: "zh-CN" },
  { name: "Hindi", nativeName: "हिन्दी", region: "Global", speechLocale: "hi-IN" },

  // West & Central Africa
  { name: "Ghanaian Pidgin", nativeName: "Ghanaian Pidgin", region: "Africa", speechLocale: "en-GH" },
  { name: "Twi (Akan)", nativeName: "Twi / Akan", region: "Africa", speechLocale: "ak-GH" },
  { name: "Fante", nativeName: "Mfantse", region: "Africa", speechLocale: "ak-GH" },
  { name: "Ga", nativeName: "Gã", region: "Africa", speechLocale: "en-GH" },
  { name: "Ewe", nativeName: "Eʋegbe", region: "Africa", speechLocale: "ee-GH" },
  { name: "Dagbani", nativeName: "Dagbanli", region: "Africa", speechLocale: "en-GH" },
  { name: "Hausa", nativeName: "Hausa", region: "Africa", speechLocale: "ha-NG" },
  { name: "Yoruba", nativeName: "Yorùbá", region: "Africa", speechLocale: "yo-NG" },
  { name: "Igbo", nativeName: "Asụsụ Igbo", region: "Africa", speechLocale: "ig-NG" },
  { name: "Nigerian Pidgin", nativeName: "Naija Pidgin", region: "Africa", speechLocale: "en-NG" },
  { name: "Wolof", nativeName: "Wolof", region: "Africa", speechLocale: "wo-SN" },
  { name: "Bambara", nativeName: "Bamanankan", region: "Africa", speechLocale: "fr-ML" },
  { name: "Lingala", nativeName: "Lingála", region: "Africa", speechLocale: "fr-CD" },

  // East, North & Southern Africa
  { name: "Swahili", nativeName: "Kiswahili", region: "Africa", speechLocale: "sw-KE" },
  { name: "Amharic", nativeName: "አማርኛ", region: "Africa", speechLocale: "am-ET" },
  { name: "Somali", nativeName: "Soomaali", region: "Africa", speechLocale: "so-SO" },
  { name: "Oromo", nativeName: "Afaan Oromoo", region: "Africa", speechLocale: "om-ET" },
  { name: "Kinyarwanda", nativeName: "Ikinyarwanda", region: "Africa", speechLocale: "rw-RW" },
  { name: "Luganda", nativeName: "Luganda", region: "Africa", speechLocale: "en-UG" },
  { name: "Shona", nativeName: "ChiShona", region: "Africa", speechLocale: "en-ZW" },
  { name: "Zulu", nativeName: "isiZulu", region: "Africa", speechLocale: "zu-ZA" },
  { name: "Xhosa", nativeName: "isiXhosa", region: "Africa", speechLocale: "xh-ZA" },
  { name: "Afrikaans", nativeName: "Afrikaans", region: "Africa", speechLocale: "af-ZA" },
  { name: "Malagasy", nativeName: "Malagasy", region: "Africa", speechLocale: "fr-MG" },

  // Europe
  { name: "German", nativeName: "Deutsch", region: "Europe", speechLocale: "de-DE" },
  { name: "Italian", nativeName: "Italiano", region: "Europe", speechLocale: "it-IT" },
  { name: "Dutch", nativeName: "Nederlands", region: "Europe", speechLocale: "nl-NL" },
  { name: "Polish", nativeName: "Polski", region: "Europe", speechLocale: "pl-PL" },
  { name: "Russian", nativeName: "Русский", region: "Europe", speechLocale: "ru-RU" },
  { name: "Ukrainian", nativeName: "Українська", region: "Europe", speechLocale: "uk-UA" },
  { name: "Turkish", nativeName: "Türkçe", region: "Europe", speechLocale: "tr-TR" },
  { name: "Greek", nativeName: "Ελληνικά", region: "Europe", speechLocale: "el-GR" },
  { name: "Swedish", nativeName: "Svenska", region: "Europe", speechLocale: "sv-SE" },
  { name: "Norwegian", nativeName: "Norsk", region: "Europe", speechLocale: "nb-NO" },
  { name: "Danish", nativeName: "Dansk", region: "Europe", speechLocale: "da-DK" },
  { name: "Finnish", nativeName: "Suomi", region: "Europe", speechLocale: "fi-FI" },
  { name: "Czech", nativeName: "Čeština", region: "Europe", speechLocale: "cs-CZ" },
  { name: "Romanian", nativeName: "Română", region: "Europe", speechLocale: "ro-RO" },
  { name: "Hungarian", nativeName: "Magyar", region: "Europe", speechLocale: "hu-HU" },
  { name: "Bulgarian", nativeName: "Български", region: "Europe", speechLocale: "bg-BG" },
  { name: "Croatian", nativeName: "Hrvatski", region: "Europe", speechLocale: "hr-HR" },
  { name: "Serbian", nativeName: "Српски", region: "Europe", speechLocale: "sr-RS" },
  { name: "Slovak", nativeName: "Slovenčina", region: "Europe", speechLocale: "sk-SK" },
  { name: "Catalan", nativeName: "Català", region: "Europe", speechLocale: "ca-ES" },

  // Asia & Middle East
  { name: "Cantonese", nativeName: "粵語", region: "Asia & Middle East", speechLocale: "zh-HK" },
  { name: "Japanese", nativeName: "日本語", region: "Asia & Middle East", speechLocale: "ja-JP" },
  { name: "Korean", nativeName: "한국어", region: "Asia & Middle East", speechLocale: "ko-KR" },
  { name: "Bengali", nativeName: "বাংলা", region: "Asia & Middle East", speechLocale: "bn-BD" },
  { name: "Urdu", nativeName: "اردو", region: "Asia & Middle East", speechLocale: "ur-PK" },
  { name: "Punjabi", nativeName: "ਪੰਜਾਬੀ", region: "Asia & Middle East", speechLocale: "pa-IN" },
  { name: "Tamil", nativeName: "தமிழ்", region: "Asia & Middle East", speechLocale: "ta-IN" },
  { name: "Telugu", nativeName: "తెలుగు", region: "Asia & Middle East", speechLocale: "te-IN" },
  { name: "Marathi", nativeName: "मराठी", region: "Asia & Middle East", speechLocale: "mr-IN" },
  { name: "Gujarati", nativeName: "ગુજરાતી", region: "Asia & Middle East", speechLocale: "gu-IN" },
  { name: "Kannada", nativeName: "ಕನ್ನಡ", region: "Asia & Middle East", speechLocale: "kn-IN" },
  { name: "Malayalam", nativeName: "മലയാളം", region: "Asia & Middle East", speechLocale: "ml-IN" },
  { name: "Indonesian", nativeName: "Bahasa Indonesia", region: "Asia & Middle East", speechLocale: "id-ID" },
  { name: "Malay", nativeName: "Bahasa Melayu", region: "Asia & Middle East", speechLocale: "ms-MY" },
  { name: "Vietnamese", nativeName: "Tiếng Việt", region: "Asia & Middle East", speechLocale: "vi-VN" },
  { name: "Thai", nativeName: "ไทย", region: "Asia & Middle East", speechLocale: "th-TH" },
  { name: "Filipino (Tagalog)", nativeName: "Tagalog", region: "Asia & Middle East", speechLocale: "fil-PH" },
  { name: "Persian (Farsi)", nativeName: "فارسی", region: "Asia & Middle East", speechLocale: "fa-IR" },
  { name: "Hebrew", nativeName: "עברית", region: "Asia & Middle East", speechLocale: "he-IL" },
  { name: "Nepali", nativeName: "नेपाली", region: "Asia & Middle East", speechLocale: "ne-NP" },
  { name: "Sinhala", nativeName: "සිංහල", region: "Asia & Middle East", speechLocale: "si-LK" },
  { name: "Burmese", nativeName: "မြန်မာဘာသာ", region: "Asia & Middle East", speechLocale: "my-MM" },
  { name: "Khmer", nativeName: "ភាសាខ្មែរ", region: "Asia & Middle East", speechLocale: "km-KH" },
  { name: "Kazakh", nativeName: "Қазақша", region: "Asia & Middle East", speechLocale: "kk-KZ" },
  { name: "Uzbek", nativeName: "Oʻzbekcha", region: "Asia & Middle East", speechLocale: "uz-UZ" },

  // Americas & Pacific
  { name: "Haitian Creole", nativeName: "Kreyòl Ayisyen", region: "Americas & Pacific", speechLocale: "ht-HT" },
  { name: "Quechua", nativeName: "Runasimi", region: "Americas & Pacific", speechLocale: "es-PE" },
  { name: "Maori", nativeName: "Te Reo Māori", region: "Americas & Pacific", speechLocale: "en-NZ" },
  { name: "Samoan", nativeName: "Gagana Sāmoa", region: "Americas & Pacific", speechLocale: "en-WS" },
];

export const LANGUAGE_REGIONS = [
  "Global",
  "Africa",
  "Europe",
  "Asia & Middle East",
  "Americas & Pacific",
] as const;

export function speechLocaleForLanguage(languageName: string): string {
  const norm = languageName.trim().toLowerCase();
  const match = WORLD_LANGUAGES.find(
    (l) => l.name.toLowerCase() === norm || l.nativeName.toLowerCase() === norm,
  );
  return match?.speechLocale ?? "en-US";
}
