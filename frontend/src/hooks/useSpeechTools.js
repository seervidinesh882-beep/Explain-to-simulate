import { useCallback, useEffect, useRef, useState } from 'react'
import {
  SPEECH_LOCALES,
  getSpeechRecognitionAPI,
  speakWithFemaleVoice,
  stopSpeech,
} from '../utils/speech'

export function useSpeechTools({ language = 'en', isMuted = false, onTranscript }) {
  const [isListening, setIsListening] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [speechError, setSpeechError] = useState('')
  const recognitionRef = useRef(null)
  const onTranscriptRef = useRef(onTranscript)

  useEffect(() => {
    onTranscriptRef.current = onTranscript
  }, [onTranscript])

  // Pre-warm speechSynthesis voices list when available
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined
    const warm = () => window.speechSynthesis.getVoices()
    warm()
    window.speechSynthesis.addEventListener?.('voiceschanged', warm)
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', warm)
    }
  }, [])

  // Immediately cancel active audio if user toggles Mute in navbar
  useEffect(() => {
    if (isMuted) {
      stopSpeech()
      setIsSpeaking(false)
    }
  }, [isMuted])

  const SpeechRecognitionAPI = getSpeechRecognitionAPI()
  const speechSupported = Boolean(SpeechRecognitionAPI)
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore already-stopped recognition errors
      }
    }
    setIsListening(false)
  }, [])

  const startListening = useCallback(
    (seedPrefix = '') => {
      setSpeechError('')
      if (!SpeechRecognitionAPI) {
        setSpeechError('Voice mic is unavailable in this browser—type or use Quick-Fill chips below.')
        return
      }

      if (isListening) {
        stopListening()
        return
      }

      try {
        const recognition = new SpeechRecognitionAPI()
        recognition.lang = SPEECH_LOCALES[language] || 'en-IN'
        recognition.continuous = true
        recognition.interimResults = true

        const prefix = (seedPrefix || '').trim()
        let finalBuffer = ''

        recognition.onresult = (event) => {
          let interim = ''
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const piece = event.results[i][0]?.transcript || ''
            if (event.results[i].isFinal) {
              finalBuffer = `${finalBuffer} ${piece}`.trim()
            } else {
              interim = `${interim} ${piece}`.trim()
            }
          }
          const spoken = [finalBuffer, interim].filter(Boolean).join(' ').trim()
          const combined = [prefix, spoken].filter(Boolean).join(' ').trim()
          if (combined && onTranscriptRef.current) {
            onTranscriptRef.current(combined)
          }
        }

        recognition.onerror = (event) => {
          setIsListening(false)
          if (event.error === 'not-allowed') {
            setSpeechError('Microphone permission denied. Type or click a Quick-Fill chip instead.')
          } else if (event.error !== 'aborted') {
            setSpeechError(`Mic paused (${event.error}). Review or edit the text directly.`)
          }
        }

        recognition.onend = () => {
          setIsListening(false)
        }

        recognitionRef.current = recognition
        recognition.start()
        setIsListening(true)
      } catch {
        setIsListening(false)
        setSpeechError('Could not start voice mic. Use text input or Quick-Fill chips.')
      }
    },
    [SpeechRecognitionAPI, isListening, language, stopListening],
  )

  const stopSpeaking = useCallback(() => {
    stopSpeech()
    setIsSpeaking(false)
  }, [])

  const speak = useCallback(
    (text, langOverride) => {
      if (!ttsSupported || !text || isMuted) return
      if (isSpeaking) {
        stopSpeaking()
        return
      }
      speakWithFemaleVoice({
        text,
        language: langOverride || language,
        isMuted,
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
      })
    },
    [isMuted, isSpeaking, language, stopSpeaking, ttsSupported],
  )

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop()
        } catch {
          // Ignore cleanup errors
        }
      }
      stopSpeech()
    }
  }, [])

  return {
    isListening,
    isSpeaking,
    speechError,
    speechSupported,
    ttsSupported,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  }
}
