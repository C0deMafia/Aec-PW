// @ts-check
/**
 * Shared JSDoc types for the browser modules. This module has no runtime code.
 * The shapes mirror the server contracts in src/domain/schema.ts (Action Card)
 * and src/routes/meta.ts (GET /api/config).
 * Other modules import them with a typedef of `import('./types.js').ActionCard` (and so on).
 */

/* ---------- Action Card (POST /api/analyze response) ---------- */

/**
 * @typedef {'medical_emergency' | 'medical_history' | 'road_accident' | 'fire' | 'natural_disaster'
 *   | 'crime_or_safety' | 'public_health' | 'other'} Domain
 * @typedef {'critical' | 'high' | 'moderate' | 'low'} Severity
 * @typedef {'caller' | 'bystander' | 'caregiver' | 'authority'} Actor
 * @typedef {'immediately' | 'within_1_hour' | 'today' | 'ongoing'} Timeframe
 * @typedef {'general_emergency' | 'ambulance' | 'police' | 'fire' | 'disaster' | 'child_helpline'
 *   | 'women_helpline'} Service
 * @typedef {'grounded' | 'transcribed' | 'unverified'} FactStatus
 * @typedef {'pass' | 'warn' | 'fail'} CheckStatus
 * @typedef {'dosage_removed' | 'number_redacted' | 'escalation_added'} ActionFlag
 * @typedef {'corroborated' | 'contradicted' | 'inconclusive' | 'skipped' | 'error'} LiveCheckStatus
 */

/**
 * @typedef {object} VerifiedFact
 * @property {string} label
 * @property {string} value
 * @property {string} evidence Verbatim quote from the input.
 * @property {number} confidence 0..1
 * @property {FactStatus} status
 * @property {boolean} needsReview
 */

/**
 * @typedef {object} VerifiedAction
 * @property {string} instruction
 * @property {Actor} actor
 * @property {Timeframe} timeframe
 * @property {string} rationale
 * @property {ActionFlag[]} flags
 */

/**
 * @typedef {'schema' | 'evidence_grounding' | 'low_confidence' | 'phone_number_guard' | 'dosage_guard'
 *   | 'critical_escalation' | 'contact_resolution' | 'prompt_injection' | 'live_check'} CheckId
 * @typedef {object} VerificationCheck
 * @property {CheckId} id
 * @property {CheckStatus} status
 * @property {string} message
 */

/**
 * @typedef {object} VerificationReport
 * @property {'verified' | 'needs_review'} status
 * @property {number} groundingScore 0..1
 * @property {VerificationCheck[]} checks
 */

/**
 * A number from the server's verified directory; never written by the AI.
 * @typedef {object} EmergencyContact
 * @property {Service} service
 * @property {string} label
 * @property {string} number
 * @property {string} tel `tel:` URI
 */

/**
 * @typedef {object} LiveCheckSource
 * @property {string} url
 * @property {string} title
 */

/**
 * @typedef {object} MapsLink
 * @property {string} url
 * @property {string} label
 */

/**
 * @typedef {object} LiveCheckResult
 * @property {LiveCheckStatus} status
 * @property {string} note
 * @property {LiveCheckSource[]} sources
 */

/**
 * @typedef {object} CardMeta
 * @property {string} requestId
 * @property {string} model
 * @property {boolean} cached
 * @property {number} latencyMs
 * @property {string} outputLanguage BCP 47 tag.
 */

/**
 * @typedef {object} ActionCard
 * @property {Domain} domain
 * @property {Severity} severity
 * @property {string} summary
 * @property {string} detectedLanguage
 * @property {string} sourceText
 * @property {VerifiedFact[]} facts
 * @property {VerifiedAction[]} actions
 * @property {string[]} redFlags
 * @property {string[]} missingInformation
 * @property {EmergencyContact[]} contacts
 * @property {VerificationReport} verification
 * @property {LiveCheckResult} liveCheck
 * @property {string} smsText
 * @property {MapsLink[]} mapsLinks
 * @property {string} disclaimer
 * @property {CardMeta} meta
 */

/* ---------- GET /api/config ---------- */

/**
 * @typedef {object} Language
 * @property {string} code
 * @property {string} name English name.
 * @property {string} nativeName
 */

/**
 * A country with its full verified directory (general emergency number first).
 * @typedef {object} Country
 * @property {string} code
 * @property {string} name
 * @property {string} emergency General emergency number.
 * @property {EmergencyContact[]} contacts
 */

/**
 * @typedef {object} Limits
 * @property {number} maxTextChars
 * @property {number} maxFiles
 * @property {number} maxFileBytes
 * @property {readonly string[]} allowedMimeTypes
 */

/**
 * @typedef {object} PublicConfig
 * @property {Language[]} languages Empty when the server sent none (the markup default stays).
 * @property {Country[]} countries Never empty.
 * @property {Limits} limits
 * @property {boolean} aiAvailable
 * @property {number} requestTimeoutMs
 */

/* ---------- Workspace ---------- */

/**
 * Body of POST /api/analyze.
 * @typedef {object} AnalyzeRequest
 * @property {string} [text]
 * @property {{ name: string, mimeType: string, data: string }[]} files Base64 without the data URL prefix.
 * @property {string} language
 * @property {string} country
 * @property {boolean} liveCheck
 * @property {{ lat: number, lng: number }} [location]
 */

/**
 * Why POST /api/analyze did not return a card.
 * @typedef {object} AnalyzeFailure
 * @property {FailureCode} code API error code, or `NETWORK` / `TIMEOUT` for client-side failures.
 * @property {string} [message]
 * @property {string[]} [details]
 * @property {string} [requestId]
 * @property {number} [retryAfterMs]
 */

/** @typedef {'VALIDATION_ERROR' | 'PAYLOAD_TOO_LARGE' | 'RATE_LIMITED' | 'AI_UNAVAILABLE' | 'AI_TIMEOUT' | 'AI_BAD_OUTPUT' | 'AI_UPSTREAM_ERROR' | 'NOT_FOUND' | 'INTERNAL' | 'NETWORK' | 'TIMEOUT'} FailureCode */

/** @typedef {{ card: ActionCard } | ({ card?: undefined } & AnalyzeFailure)} AnalyzeResult */

/**
 * @typedef {object} CardEntry
 * @property {string} id URL-safe id used in /app/cards/<id>.
 * @property {number} createdAt Epoch ms.
 * @property {ActionCard} card
 */

/**
 * @typedef {object} Attachment
 * @property {number} id
 * @property {File} file
 * @property {string} mimeType Canonical allowed type.
 */

/**
 * @typedef {object} Route
 * @property {string} name
 * @property {string} title
 * @property {string[]} params
 * @property {string} path
 */

/**
 * @typedef {object} Crumb
 * @property {string} label
 * @property {string} href
 */

/**
 * One-click demo Intake. All people, places and messages are fictional.
 * @typedef {object} SampleIntake
 * @property {string} id Stable identifier.
 * @property {string} title Short button label.
 * @property {string} description One-line explanation shown on the samples page.
 * @property {('text' | 'photo' | 'voice' | 'live')[]} inputs Input types the sample exercises.
 * @property {import('./render/icons.js').IconName} icon
 * @property {string} text Messy Intake text exactly as a user might type or paste it.
 * @property {boolean} [liveCheck] Whether the sample enables the live web cross-check.
 * @property {{ name: string, lines: string[] }} [image] Fictional document drawn at runtime and attached as a PNG.
 */

export {};
