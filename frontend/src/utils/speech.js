/**
 * Speech utilities: Web Speech API transcription + natural female TTS with number normalization.
 */

export const SPEECH_LOCALES = {
  en: 'en-IN',
  kn: 'kn-IN',
  hi: 'hi-IN',
}

const PRIORITY_NATURAL_VOICES = [
  'samantha',
  'ava',
  'google uk english female',
  'google us english',
]

const PREFERRED_FEMALE_VOICE_HINTS = [
  ...PRIORITY_NATURAL_VOICES,
  'veena',
  'lekha',
  'vani',
  'raveena',
  'aditi',
  'swara',
  'neerja',
  'heera',
  'kalpana',
  'sapna',
  'karen',
  'moira',
  'tessa',
  'aria',
  'jenny',
  'zira',
  'allison',
  'victoria',
  'google हिन्दी',
  'google ಕನ್ನಡ',
  'natural',
  'female',
  'woman',
]

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
]

const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function numberToEnglishWords(n) {
  const num = Number(n)
  if (!Number.isFinite(num) || num < 0 || num > 999) return String(n)
  if (num < 20) return ONES[num]
  if (num < 100) {
    const t = Math.floor(num / 10)
    const r = num % 10
    return r ? `${TENS[t]} ${ONES[r]}` : TENS[t]
  }
  const h = Math.floor(num / 100)
  const rest = num % 100
  return rest ? `${ONES[h]} hundred ${numberToEnglishWords(rest)}` : `${ONES[h]} hundred`
}

/**
 * Converts code symbols and raw syntax punctuation into natural spoken English phrases.
 */
export function formatCodeForSpeech(text) {
  if (!text) return ''
  return String(text)
    .replace(/->/g, ' pointer ')
    .replace(/!=/g, ' is not equal to ')
    .replace(/==/g, ' is equal to ')
    .replace(/<=/g, ' is less than or equal to ')
    .replace(/>=/g, ' is greater than or equal to ')
    .replace(/\bNULL\b/g, ' null ')
    .replace(/\bnull\b/g, ' null ')
    .replace(/\bmalloc\b/gi, ' memory allocation ')
    .replace(/[{};]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Normalizes code arrows, modulo operators, and standalone numbers for natural spoken TTS.
 */
export function normalizeTextForSpeech(text, language = 'en') {
  if (!text) return ''
  let normalized = language === 'en' ? formatCodeForSpeech(text) : String(text)

  normalized = normalized
    .replace(/->/g, language === 'en' ? ' pointer ' : ' ')
    .replace(/<=/g, language === 'en' ? ' is less than or equal to ' : ' <= ')
    .replace(/>=/g, language === 'en' ? ' is greater than or equal to ' : ' >= ')
    .replace(/!=/g, language === 'en' ? ' is not equal to ' : ' != ')
    .replace(/==/g, language === 'en' ? ' is equal to ' : ' ')
    .replace(/\+\+/g, ' plus plus ')
    .replace(/O\(1\)/g, language === 'en' ? 'order of one' : 'O of 1')
    .replace(/O\(n\)/gi, language === 'en' ? 'order of n' : 'O of n')
    .replace(/(\d+)\s*%/g, (_, num) =>
      language === 'en'
        ? `${numberToEnglishWords(num)} percent`
        : language === 'hi'
          ? `${num} प्रतिशत`
          : `${num} ಶೇಕಡಾ`,
    )
    .replace(/%\s*([A-Za-z0-9_]+)/g, (_, modTarget) =>
      language === 'en' ? ` modulo ${modTarget}` : ` mod ${modTarget}`,
    )

  if (language === 'en') {
    normalized = normalized.replace(/\b(\d{1,3})\b/g, (_, digits) =>
      numberToEnglishWords(digits),
    )
  } else {
    normalized = normalized.replace(/(\D)(\d+)/g, '$1 $2').replace(/(\d+)(\D)/g, '$1 $2')
  }

  return normalized.replace(/\s+/g, ' ').trim()
}

/**
 * Selects the clearest natural English (Samantha, Ava, Google UK/US Female, en-IN/en-US) or local voice.
 */
export function pickFemaleVoice(voices = [], language = 'en') {
  if (!voices.length) return null

  const langPrefix = (language || 'en').toLowerCase()
  const preferredLocales =
    langPrefix === 'kn'
      ? ['kn-in', 'kn']
      : langPrefix === 'hi'
        ? ['hi-in', 'hi']
        : ['en-us', 'en-in', 'en-gb', 'en']

  const matchingVoices = voices.filter((v) => {
    const vLang = (v.lang || '').toLowerCase()
    return preferredLocales.some((loc) => vLang === loc || vLang.startsWith(langPrefix))
  })

  const pool = matchingVoices.length > 0 ? matchingVoices : voices

  for (const priorityHint of PRIORITY_NATURAL_VOICES) {
    const exactMatch = pool.find((v) => (v.name || '').toLowerCase().includes(priorityHint))
    if (exactMatch) return exactMatch
  }

  const femaleVoice = pool.find((v) => {
    const name = (v.name || '').toLowerCase()
    return PREFERRED_FEMALE_VOICE_HINTS.some((hint) => name.includes(hint))
  })

  if (femaleVoice) return femaleVoice

  for (const loc of preferredLocales) {
    const exact = pool.find((v) => (v.lang || '').toLowerCase() === loc)
    if (exact) return exact
  }
  return pool[0] || null
}

export function stopSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel()
  }
}

export function speakWithFemaleVoice({
  text,
  language = 'en',
  isMuted = false,
  onStart,
  onEnd,
}) {
  if (isMuted || typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
    onEnd?.()
    return false
  }

  window.speechSynthesis.cancel()
  const spokenText = normalizeTextForSpeech(text, language)
  const utterance = new SpeechSynthesisUtterance(spokenText)
  utterance.lang = SPEECH_LOCALES[language] || 'en-US'
  utterance.rate = 0.94
  utterance.pitch = 1.04

  const voices = window.speechSynthesis.getVoices()
  const chosenVoice = pickFemaleVoice(voices, language)
  if (chosenVoice) {
    utterance.voice = chosenVoice
  }

  utterance.onstart = () => onStart?.()
  utterance.onend = () => onEnd?.()
  utterance.onerror = () => onEnd?.()

  onStart?.()
  window.speechSynthesis.speak(utterance)
  return true
}

export function getSpeechRecognitionAPI() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}
