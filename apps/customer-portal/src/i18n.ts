import type { ClaimType, DocType, LanguageCode } from "./types";

export const LANGUAGES: Array<{
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  speechLocale: string;
}> = [
  { code: "en", nativeName: "English", englishName: "English", speechLocale: "en-IN" },
  { code: "hi", nativeName: "हिन्दी", englishName: "Hindi", speechLocale: "hi-IN" },
  { code: "te", nativeName: "తెలుగు", englishName: "Telugu", speechLocale: "te-IN" },
  { code: "kn", nativeName: "ಕನ್ನಡ", englishName: "Kannada", speechLocale: "kn-IN" },
];

const LANG_KEY = "claimdesk.lang.v1";

export function loadSavedLanguage(): LanguageCode {
  try {
    const raw = window.localStorage.getItem(LANG_KEY);
    if (raw === "en" || raw === "hi" || raw === "te" || raw === "kn") return raw;
  } catch {
    // ignore
  }
  return "en";
}

export function saveLanguage(lang: LanguageCode): void {
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}

export interface TranslationDict {
  trackShort: string;
  heroTitle: string;
  heroSubtitle: string;
  fileClaimTitle: string;
  fileClaimDesc: string;
  trackClaimTitle: string;
  trackClaimDesc: string;
  guideTitle: string;
  guideDesc: string;
  draftBannerTitle: string;
  resumeDraft: string;
  discard: string;

  backHome: string;
  verifyEyebrow: string;
  verifyTitle: string;
  verifySub: string;
  trackLookupEyebrow: string;
  trackLookupTitle: string;
  trackLookupSub: string;
  claimRefLabel: string;
  policyNoLabel: string;
  regNoLabel: string;
  regHint: string;
  verifyContinue: string;
  verifying: string;
  viewStatus: string;
  findingClaim: string;
  switchToTrack: string;
  switchToFile: string;

  steps: [string, string, string, string, string, string];
  stepOf: (step: number, total: number, name: string) => string;
  continueBtn: string;
  submitClaim: string;
  submittingClaim: string;

  incidentHeading: string;
  incidentSub: string;
  typeOfIncident: string;
  whatToChoose: string;
  incidentDateLabel: string;
  today: string;
  yesterday: string;
  describeLabel: string;
  describeHint: string;
  incidentTypes: Record<ClaimType, { label: string; hint: string }>;

  voiceStart: string;
  voiceStop: string;
  voiceRequesting: string;
  voiceListening: string;
  voiceProcessing: string;
  voiceDisclosure: (locale: string) => string;
  voiceUnsupported: string;
  voiceInsecureContext: string;
  voicePermissionDenied: string;
  voiceRetry: string;
  voiceErrorGeneric: string;
  voiceReviewNote: string;
  voiceConfirmed: string;
  voiceTranslateBtn: string;
  voiceTranslating: string;
  voiceEnglishLabel: string;
  voiceUseEnglish: string;
  voiceTranslateUnconfigured: string;
  voiceTranslateFailed: string;

  garageHeading: string;
  garageSub: string;
  garageSearchPlaceholder: string;
  cashlessOnly: string;
  garageUndecided: string;
  garageUndecidedSub: string;
  decideLater: string;
  cashless: string;
  reimburse: string;

  declHeading: string;
  declSub: string;
  causeLabel: string;
  qLicence: string;
  qLicenceSub: string;
  qAlcohol: string;
  qAlcoholSub: string;
  qCommercial: string;
  qCommercialSub: string;
  yes: string;
  no: string;

  evidenceHeading: string;
  evidenceSub: string;
  uploadedPhotos: string;
  addMore: string;
  takePhoto: string;
  chooseGallery: string;
  checklistHeading: string;
  checklistSub: string;
  added: string;
  notAdded: string;
  missingLaterStrip: string;

  estimateHeading: string;
  estimateSub: string;
  addAnotherLine: string;
  totalQuoted: string;
  skipEstimate: string;

  reviewHeading: string;
  reviewSub: string;
  editBtn: string;

  trackPageTitle: string;
  whatHappensNext: string;
  claimProgress: string;
  nextAction: string;
  addRemainingDocs: string;
  viewDetails: string;
  hideDetails: string;
  docsLabels: Record<DocType, string>;
}

const EN: TranslationDict = {
  trackShort: "Track",
  heroTitle: "We're here to help",
  heroSubtitle: "File a motor claim or track your existing claim in minutes — in your preferred language.",
  fileClaimTitle: "File a claim",
  fileClaimDesc: "Report vehicle damage with guided steps, voice input, and damage photos.",
  trackClaimTitle: "Track my claim",
  trackClaimDesc: "Check live updates, next steps, and upload missing documents.",
  guideTitle: "Claim guide & document checklist",
  guideDesc: "See what you need for accidents, glass, flood, or theft.",
  draftBannerTitle: "Unfinished claim draft",
  resumeDraft: "Resume draft",
  discard: "Discard",

  backHome: "Back to home",
  verifyEyebrow: "Policy Verification",
  verifyTitle: "Find your policy",
  verifySub: "Enter your policy number and vehicle registration to confirm coverage.",
  trackLookupEyebrow: "Claim Lookup",
  trackLookupTitle: "Track your claim",
  trackLookupSub: "Enter your claim reference, policy number, and vehicle registration.",
  claimRefLabel: "Claim reference",
  policyNoLabel: "Policy number",
  regNoLabel: "Vehicle registration",
  regHint: "Works with or without hyphens (KA-03-LM-4321 or KA03LM4321)",
  verifyContinue: "Verify & continue",
  verifying: "Verifying policy…",
  viewStatus: "View claim status",
  findingClaim: "Finding claim…",
  switchToTrack: "Already filed? Track an existing claim",
  switchToFile: "Need to start a claim? File a new claim",

  steps: ["Incident", "Garage", "Declarations", "Documents & Photos", "Estimate", "Review"],
  stepOf: (s, t, n) => `Step ${s} of ${t} · ${n}`,
  continueBtn: "Continue",
  submitClaim: "Submit claim",
  submittingClaim: "Submitting claim…",

  incidentHeading: "Tell us what happened",
  incidentSub: "Share a few details by tapping damaged areas, typing, or speaking in your language.",
  typeOfIncident: "Type of incident",
  whatToChoose: "What to choose?",
  incidentDateLabel: "Incident date",
  today: "Today",
  yesterday: "Yesterday",
  describeLabel: "Describe what happened",
  describeHint: "Include where it happened and which parts were affected. You can speak or type below.",
  incidentTypes: {
    accident: { label: "Accident", hint: "Collision, dent, or impact damage" },
    glass: { label: "Glass", hint: "Windshield, window, or sunroof crack" },
    flood: { label: "Flood", hint: "Waterlogging, rain, or storm damage" },
    theft: { label: "Theft", hint: "Vehicle stolen or missing" },
  },

  voiceStart: "Speak description",
  voiceStop: "Stop recording",
  voiceRequesting: "Allow microphone access…",
  voiceListening: "Listening… speak clearly",
  voiceProcessing: "Finishing transcript…",
  voiceDisclosure: (loc) =>
    `Voice input uses your browser's speech service (${loc}) to convert speech to text. ClaimDesk does not save raw audio.`,
  voiceUnsupported: "Voice input isn't supported in this browser. Type your description below.",
  voiceInsecureContext:
    "Mobile microphone access requires HTTPS (or localhost). Open this page over HTTPS or type your description below.",
  voicePermissionDenied:
    "Microphone permission was blocked. Tap the lock icon next to the address bar to allow Microphone, then tap Retry.",
  voiceRetry: "Try mic again",
  voiceErrorGeneric: "Could not capture speech clearly. You can retry or type below.",
  voiceReviewNote: "Review and edit the transcript above before continuing.",
  voiceConfirmed: "Reviewed & ready",
  voiceTranslateBtn: "Translate to English",
  voiceTranslating: "Translating to English…",
  voiceEnglishLabel: "English translation",
  voiceUseEnglish: "Use English text",
  voiceTranslateUnconfigured:
    "Server runtime translation is disabled (PO-authorized TRANSLATION_API_KEY not configured). Your original text is saved safely for officers.",
  voiceTranslateFailed: "Could not translate right now. Your original text is kept safely.",

  garageHeading: "Choose a repair garage",
  garageSub: "Cashless network garages settle directly with ClaimDesk. Other garages work via reimbursement.",
  garageSearchPlaceholder: "Search garage or city…",
  cashlessOnly: "Cashless only",
  garageUndecided: "I haven't chosen a garage yet",
  garageUndecidedSub: "Continue now and select a workshop later.",
  decideLater: "Decide later",
  cashless: "Cashless",
  reimburse: "Reimburse",

  declHeading: "Incident declarations",
  declSub: "Answer honestly based on what you know about the incident.",
  causeLabel: "Primary cause of damage",
  qLicence: "Did the driver have a valid driving licence?",
  qLicenceSub: "Required for own-damage coverage at the time of the incident",
  qAlcohol: "Were alcohol or drugs involved?",
  qAlcoholSub: "Applies to whoever was driving or controlling the car",
  qCommercial: "Was the car being used commercially?",
  qCommercialSub: "For example as a taxi, ride-share, or paid transport",
  yes: "Yes",
  no: "No",

  evidenceHeading: "Add damage photos",
  evidenceSub: "Upload clear photos of the damage from multiple angles to speed up review.",
  uploadedPhotos: "Uploaded photos",
  addMore: "Add more",
  takePhoto: "Take photo",
  chooseGallery: "Choose from gallery",
  checklistHeading: "Claim documents checklist",
  checklistSub: "Tap any document you already have ready.",
  added: "Added",
  notAdded: "Not added",
  missingLaterStrip: "Missing items can be added later from your claim tracking dashboard.",

  estimateHeading: "Repair estimate (optional)",
  estimateSub: "Add estimate lines if the garage gave you a quote, or skip and add it later.",
  addAnotherLine: "+ Add another line",
  totalQuoted: "Total quoted",
  skipEstimate: "Skip for now — let garage add estimate later →",

  reviewHeading: "Review & submit",
  reviewSub: "Check your details before sending your claim to our team.",
  editBtn: "Edit",

  trackPageTitle: "Track Your Claim",
  whatHappensNext: "What happens next?",
  claimProgress: "Claim progress",
  nextAction: "Next action",
  addRemainingDocs: "Add remaining documents & photos",
  viewDetails: "View details",
  hideDetails: "Hide details",
  docsLabels: {
    RC: "Registration Certificate (RC)",
    DRIVING_LICENCE: "Driving Licence",
    REPAIR_ESTIMATE: "Garage Repair Estimate",
    PHOTOS: "Damage Photos",
    FIR: "Police FIR Copy",
    BOTH_KEYS: "Both Original Keys",
  },
};

const HI: TranslationDict = {
  trackShort: "ट्रैक करें",
  heroTitle: "हम मदद के लिए तैयार हैं",
  heroSubtitle: "अपनी भाषा में कुछ ही मिनटों में मोटर क्लेम दर्ज करें या लाइव स्थिति देखें।",
  fileClaimTitle: "नया क्लेम दर्ज करें",
  fileClaimDesc: "आसान चरणों, वॉइस इनपुट और फोटो के साथ वाहन नुकसान की रिपोर्ट करें।",
  trackClaimTitle: "क्लेम ट्रैक करें",
  trackClaimDesc: "ताज़ा स्थिति, अगले कदम देखें और बचे दस्तावेज़ अपलोड करें।",
  guideTitle: "क्लेम गाइड और दस्तावेज़ सूची",
  guideDesc: "एक्सीडेंट, ग्लास, बाढ़ या चोरी के लिए जरूरी दस्तावेज़ जानें।",
  draftBannerTitle: "अधूरा क्लेम ड्राफ्ट",
  resumeDraft: "जारी रखें",
  discard: "हटाएं",

  backHome: "होम पर लौटें",
  verifyEyebrow: "पॉलिसी सत्यापन",
  verifyTitle: "अपनी पॉलिसी खोजें",
  verifySub: "कवरेज की पुष्टि के लिए पॉलिसी नंबर और वाहन रजिस्ट्रेशन नंबर दर्ज करें।",
  trackLookupEyebrow: "क्लेम खोजें",
  trackLookupTitle: "क्लेम की स्थिति देखें",
  trackLookupSub: "अपना क्लेम नंबर, पॉलिसी नंबर और वाहन नंबर दर्ज करें।",
  claimRefLabel: "क्लेम संदर्भ नंबर",
  policyNoLabel: "पॉलिसी नंबर",
  regNoLabel: "वाहन रजिस्ट्रेशन नंबर",
  regHint: "हाइफ़न के साथ या बिना लिखें (जैसे KA-03-LM-4321 या KA03LM4321)",
  verifyContinue: "सत्यापित करें और आगे बढ़ें",
  verifying: "पॉलिसी जाँची जा रही है…",
  viewStatus: "क्लेम स्थिति देखें",
  findingClaim: "क्लेम खोजा जा रहा है…",
  switchToTrack: "पहले से क्लेम दर्ज है? स्थिति ट्रैक करें",
  switchToFile: "नया क्लेम शुरू करना है? यहाँ क्लिक करें",

  steps: ["घटना", "गैराज", "घोषणाएं", "दस्तावेज़ व फोटो", "अनुमान", "समीक्षा"],
  stepOf: (s, t, n) => `चरण ${s} / ${t} · ${n}`,
  continueBtn: "आगे बढ़ें",
  submitClaim: "क्लेम सबमिट करें",
  submittingClaim: "क्लेम सबमिट हो रहा है…",

  incidentHeading: "बताएं क्या हुआ",
  incidentSub: "कार पर क्षतिग्रस्त हिस्सा चुनें, लिखें या अपनी भाषा में बोलकर बताएं।",
  typeOfIncident: "घटना का प्रकार",
  whatToChoose: "क्या चुनें?",
  incidentDateLabel: "घटना की तारीख",
  today: "आज",
  yesterday: "कल",
  describeLabel: "घटना का विवरण लिखें या बोलें",
  describeHint: "घटना कहाँ हुई और कौन सा हिस्सा क्षतिग्रस्त हुआ बताएं।",
  incidentTypes: {
    accident: { label: "दुर्घटना", hint: "टक्कर या वाहन पर खरोंच/डेंट" },
    glass: { label: "कांच टूटना", hint: "विंडशील्ड या खिड़की का शीशा" },
    flood: { label: "बाढ़ / पानी", hint: "जलभराव या बारिश से नुकसान" },
    theft: { label: "चोरी", hint: "वाहन चोरी या गुम होना" },
  },

  voiceStart: "हिन्दी में बोलें",
  voiceStop: "रिकॉर्डिंग रोकें",
  voiceRequesting: "माइक्रोफ़ोन अनुमति दें…",
  voiceListening: "सुन रहे हैं… स्पष्ट बोलें",
  voiceProcessing: "लिखावट तैयार हो रही है…",
  voiceDisclosure: (loc) =>
    `वॉइस इनपुट आपके ब्राउज़र की स्पीच सेवा (${loc}) का उपयोग करता है। ClaimDesk कच्चा ऑडियो सेव नहीं करता।`,
  voiceUnsupported: "इस ब्राउज़र में वॉइस टाइपिंग उपलब्ध नहीं है। कृपया नीचे टाइप करें।",
  voiceInsecureContext:
    "मोबाइल पर माइक उपयोग के लिए HTTPS (या localhost) ज़रूरी है। HTTPS से खोलें या नीचे टाइप करें।",
  voicePermissionDenied:
    "माइक्रोफ़ोन की अनुमति बंद है। एड्रेस बार के आइकन से माइक्रोफ़ोन की अनुमति दें और फिर प्रयास करें।",
  voiceRetry: "माइक फिर से आज़माएं",
  voiceErrorGeneric: "आवाज़ साफ़ समझ नहीं आई। कृपया फिर से बोलें या टाइप करें।",
  voiceReviewNote: "आगे बढ़ने से पहले ऊपर लिखे विवरण को जांचें और सुधारें।",
  voiceConfirmed: "जाँचा गया",
  voiceTranslateBtn: "अंग्रेज़ी में अनुवाद करें",
  voiceTranslating: "अंग्रेज़ी में अनुवाद हो रहा है…",
  voiceEnglishLabel: "अंग्रेज़ी अनुवाद",
  voiceUseEnglish: "अंग्रेज़ी टेक्स्ट उपयोग करें",
  voiceTranslateUnconfigured:
    "सर्वर अनुवाद बंद है (अधिकृत TRANSLATION_API_KEY सेट नहीं है)। आपका मूल विवरण सुरक्षित सहेजा जाएगा।",
  voiceTranslateFailed: "अभी अनुवाद नहीं हो सका। आपका मूल विवरण सुरक्षित सहेजा जाएगा।",

  garageHeading: "रिपेयर गैराज चुनें",
  garageSub: "कैशलेस नेटवर्क गैराज में भुगतान सीधे होता है। अन्य गैराज में रीइम्बर्समेंट मिलता है।",
  garageSearchPlaceholder: "गैराज या शहर खोजें…",
  cashlessOnly: "केवल कैशलेस",
  garageUndecided: "मैंने अभी गैराज नहीं चुना है",
  garageUndecidedSub: "आप अभी आगे बढ़ सकते हैं और बाद में गैराज चुन सकते हैं।",
  decideLater: "बाद में चुनें",
  cashless: "कैशलेस",
  reimburse: "रीइम्बर्स",

  declHeading: "घटना घोषणाएं",
  declSub: "घटना के बारे में सही जानकारी चुनें।",
  causeLabel: "नुकसान का मुख्य कारण",
  qLicence: "क्या ड्राइवर के पास वैध ड्राइविंग लाइसेंस था?",
  qLicenceSub: "कवरेज के लिए घटना के समय वैध लाइसेंस आवश्यक है",
  qAlcohol: "क्या शराब या नशीले पदार्थ शामिल थे?",
  qAlcoholSub: "वाहन चलाने वाले व्यक्ति पर लागू",
  qCommercial: "क्या वाहन का उपयोग व्यावसायिक रूप से हो रहा था?",
  qCommercialSub: "जैसे टैक्सी, राइड-शेयर या माल ढुलाई",
  yes: "हाँ",
  no: "नहीं",

  evidenceHeading: "नुकसान की फोटो जोड़ें",
  evidenceSub: "तेज़ जांच के लिए क्षतिग्रस्त हिस्से की साफ़ फोटो अपलोड करें।",
  uploadedPhotos: "अपलोड की गई फोटो",
  addMore: "और जोड़ें",
  takePhoto: "फोटो खींचें",
  chooseGallery: "गैलरी से चुनें",
  checklistHeading: "दस्तावेज़ सूची",
  checklistSub: "जो दस्तावेज़ आपके पास हैं उन्हें चुनें।",
  added: "जोड़ा गया",
  notAdded: "नहीं जोड़ा",
  missingLaterStrip: "छूटे हुए दस्तावेज़ आप बाद में ट्रैकिंग पेज से भी जोड़ सकते हैं।",

  estimateHeading: "मरम्मत अनुमान (वैकल्पिक)",
  estimateSub: "गैराज का कोटेशन हो तो जोड़ें, या आगे बढ़ें और बाद में जोड़ें।",
  addAnotherLine: "+ नई लाइन जोड़ें",
  totalQuoted: "कुल अनुमान",
  skipEstimate: "अभी छोड़ें — गैराज बाद में जोड़ेगा →",

  reviewHeading: "समीक्षा और सबमिट",
  reviewSub: "सबमिट करने से पहले अपने क्लेम का विवरण जांच लें।",
  editBtn: "बदलें",

  trackPageTitle: "क्लेम ट्रैक करें",
  whatHappensNext: "आगे क्या होगा?",
  claimProgress: "क्लेम प्रगति",
  nextAction: "अगला कदम",
  addRemainingDocs: "बचे दस्तावेज़ और फोटो जोड़ें",
  viewDetails: "विवरण देखें",
  hideDetails: "विवरण छुपाएं",
  docsLabels: {
    RC: "रजिस्ट्रेशन सर्टिफिकेट (RC)",
    DRIVING_LICENCE: "ड्राइविंग लाइसेंस",
    REPAIR_ESTIMATE: "गैराज रिपेयर एस्टिमेट",
    PHOTOS: "नुकसान की फोटो",
    FIR: "पुलिस FIR कॉपी",
    BOTH_KEYS: "दोनों मूल चाबियाँ",
  },
};

const TE: TranslationDict = {
  trackShort: "ట్రాక్",
  heroTitle: "మేము సహాయం చేయడానికి ఉన్నాము",
  heroSubtitle: "మీ భాషలో కొన్ని నిమిషాల్లో మోటార్ క్లెయిమ్ నమోదు చేయండి లేదా స్థితిని చూడండి.",
  fileClaimTitle: "కొత్త క్లెయిమ్ నమోదు",
  fileClaimDesc: "వాయిస్ ఇన్‌పుట్ మరియు ఫోటోలతో వాహన నష్టాన్ని సులభంగా నమోదు చేయండి.",
  trackClaimTitle: "నా క్లెయిమ్ ట్రాక్ చేయండి",
  trackClaimDesc: "లైవ్ అప్‌డేట్‌లు, తదుపరి దశలు చూడండి మరియు పత్రాలు అప్‌లోడ్ చేయండి.",
  guideTitle: "క్లెయిమ్ గైడ్ & పత్రాల జాబితా",
  guideDesc: "ప్రమాదం, గ్లాస్, వరద లేదా దొంగతనానికి అవసరమైన పత్రాలు చూడండి.",
  draftBannerTitle: "అసంపూర్ణ క్లెయిమ్ డ్రాఫ్ట్",
  resumeDraft: "కొనసాగించు",
  discard: "తొలగించు",

  backHome: "హోమ్‌కు వెళ్ళండి",
  verifyEyebrow: "పాలసీ నిర్ధారణ",
  verifyTitle: "మీ పాలసీని కనుగొనండి",
  verifySub: "కవరేజ్ నిర్ధారించడానికి పాలసీ నంబర్ మరియు వాహన రిజిస్ట్రేషన్ నంబర్ ఇవ్వండి.",
  trackLookupEyebrow: "క్లెయిమ్ శోధన",
  trackLookupTitle: "మీ క్లెయిమ్ ట్రాక్ చేయండి",
  trackLookupSub: "మీ క్లెయిమ్ రిఫరెన్స్, పాలసీ నంబర్ మరియు వాహన నంబర్ నమోదు చేయండి.",
  claimRefLabel: "క్లెయిమ్ రిఫరెన్స్",
  policyNoLabel: "పాలసీ నంబర్",
  regNoLabel: "వాహన రిజిస్ట్రేషన్ నంబర్",
  regHint: "హైఫన్‌లతో లేదా లేకుండా ఇవ్వవచ్చు (KA-03-LM-4321 లేదా KA03LM4321)",
  verifyContinue: "నిర్ధారించి కొనసాగండి",
  verifying: "పాలసీని తనిఖీ చేస్తోంది…",
  viewStatus: "క్లెయిమ్ స్థితి చూడండి",
  findingClaim: "క్లెయిమ్ కనుగొంటోంది…",
  switchToTrack: "ఇప్పటికే నమోదు చేశారా? క్లెయిమ్ ట్రాక్ చేయండి",
  switchToFile: "కొత్త క్లెయిమ్ ప్రారంభించాలా? ఇక్కడ క్లిక్ చేయండి",

  steps: ["సంఘటన", "గ్యారేజ్", "ప్రకటనలు", "పత్రాలు & ఫోటోలు", "అంచనా", "సమీక్ష"],
  stepOf: (s, t, n) => `దశ ${s} / ${t} · ${n}`,
  continueBtn: "కొనసాగించు",
  submitClaim: "క్లెయిమ్ సమర్పించు",
  submittingClaim: "సమర్పిస్తోంది…",

  incidentHeading: "ఏమి జరిగిందో చెప్పండి",
  incidentSub: "కారుపై దెబ్బతిన్న భాగాన్ని ఎంచుకోండి, టైప్ చేయండి లేదా తెలుగులో మాట్లాడండి.",
  typeOfIncident: "సంఘటన రకం",
  whatToChoose: "ఏది ఎంచుకోవాలి?",
  incidentDateLabel: "సంఘటన తేదీ",
  today: "ఈరోజు",
  yesterday: "నిన్న",
  describeLabel: "జరిగిన విషయాన్ని వివరించండి",
  describeHint: "ఎక్కడ జరిగిందో మరియు ఏ భాగాలు దెబ్బతిన్నాయో చెప్పండి.",
  incidentTypes: {
    accident: { label: "ప్రమాదం", hint: "ఢీకొనడం లేదా బాహ్య నష్టం" },
    glass: { label: "గాజు పగులు", hint: "విండ్‌షీల్డ్ లేదా కిటికీ గాజు" },
    flood: { label: "వరద / నీరు", hint: "వర్షం లేదా నీటి నష్టం" },
    theft: { label: "దొంగతనం", hint: "వాహనం దొంగిలించబడింది" },
  },

  voiceStart: "తెలుగులో మాట్లాడండి",
  voiceStop: "రికార్డింగ్ ఆపండి",
  voiceRequesting: "మైక్రోఫోన్ అనుమతి ఇవ్వండి…",
  voiceListening: "వింటున్నాము… స్పష్టంగా మాట్లాడండి",
  voiceProcessing: "టెక్స్ట్ సిద్ధమవుతోంది…",
  voiceDisclosure: (loc) =>
    `వాయిస్ ఇన్‌పుట్ మీ బ్రౌజర్ స్పీచ్ సేవ (${loc}) ఉపయోగిస్తుంది. ClaimDesk ఆడియోను సేవ్ చేయదు.`,
  voiceUnsupported: "ఈ బ్రౌజర్‌లో వాయిస్ ఇన్‌పుట్ అందుబాటులో లేదు. దయచేసి క్రింద టైప్ చేయండి.",
  voiceInsecureContext:
    "మొబైల్‌లో మైక్ ఉపయోగించడానికి HTTPS (లేదా localhost) అవసరం. HTTPS లో తెరవండి లేదా క్రింద టైప్ చేయండి.",
  voicePermissionDenied:
    "మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. అడ్రస్ బార్ పక్కన ఉన్న ఐకాన్‌లో మైక్ అనుమతి ఇచ్చి మళ్లీ ప్రయత్నించండి.",
  voiceRetry: "మళ్ళీ ప్రయత్నించండి",
  voiceErrorGeneric: "మాట స్పష్టంగా అందలేదు. దయచేసి మళ్ళీ ప్రయత్నించండి లేదా టైప్ చేయండి.",
  voiceReviewNote: "కొనసాగే ముందు పై వచనాన్ని సరిచూసి అవసరమైతే మార్చండి.",
  voiceConfirmed: "సరిచూడబడింది",
  voiceTranslateBtn: "ఆంగ్లంలోకి అనువదించండి",
  voiceTranslating: "ఆంగ్లంలోకి అనువదిస్తోంది…",
  voiceEnglishLabel: "ఆంగ్ల అనువాదం (English)",
  voiceUseEnglish: "ఆంగ్ల వచనాన్ని వాడండి",
  voiceTranslateUnconfigured:
    "సర్వర్ అనువాదం నిలిపివేయబడింది (TRANSLATION_API_KEY సెట్ చేయబడలేదు). మీ తెలుగు వివరం సురక్షితంగా సేవ్ అవుతుంది.",
  voiceTranslateFailed: "ఇప్పుడు అనువాదం సాధ్యం కాలేదు. మీ అసలు వివరం సురక్షితంగా ఉంటుంది.",

  garageHeading: "రిపేర్ గ్యారేజ్ ఎంచుకోండి",
  garageSub: "నెట్‌వర్క్ గ్యారేజీలలో క్యాష్‌లెస్ రిపేర్ లభిస్తుంది. ఇతర గ్యారేజీలలో రీయింబర్స్‌మెంట్ ఉంటుంది.",
  garageSearchPlaceholder: "గ్యారేజ్ లేదా నగరం శోధించండి…",
  cashlessOnly: "క్యాష్‌లెస్ మాత్రమే",
  garageUndecided: "నేను ఇంకా గ్యారేజ్ ఎంచుకోలేదు",
  garageUndecidedSub: "ఇప్పుడు కొనసాగి, తర్వాత గ్యారేజ్ జోడించవచ్చు.",
  decideLater: "తర్వాత ఎంచుకోండి",
  cashless: "క్యాష్‌లెస్",
  reimburse: "రీయింబర్స్",

  declHeading: "సంఘటన ప్రకటనలు",
  declSub: "మీకు తెలిసిన వివరాల ప్రకారం సమాధానం ఇవ్వండి.",
  causeLabel: "నష్టానికి ప్రధాన కారణం",
  qLicence: "డ్రైవర్‌కు చెల్లుబాటు అయ్యే డ్రైవింగ్ లైసెన్స్ ఉందా?",
  qLicenceSub: "సంఘటన సమయంలో చెల్లుబాటు అయ్యే లైసెన్స్ అవసరం",
  qAlcohol: "మద్యం లేదా మత్తుపదార్థాల ప్రభావం ఉందా?",
  qAlcoholSub: "వాహనం నడిపిన వ్యక్తికి వర్తిస్తుంది",
  qCommercial: "వాహనాన్ని వాణిజ్య అవసరాలకు ఉపయోగించారా?",
  qCommercialSub: "ఉదాహరణకు టాక్సీ లేదా రవాణా కోసం",
  yes: "అవును",
  no: "కాదు",

  evidenceHeading: "నష్టం ఫోటోలు జోడించండి",
  evidenceSub: "త్వరిత సమీక్ష కోసం దెబ్బతిన్న భాగాల స్పష్టమైన ఫోటోలు అప్‌లోడ్ చేయండి.",
  uploadedPhotos: "అప్‌లోడ్ చేసిన ఫోటోలు",
  addMore: "మరిన్ని జోడించండి",
  takePhoto: "ఫోటో తీయండి",
  chooseGallery: "గ్యాలరీ నుండి ఎంచుకోండి",
  checklistHeading: "క్లెయిమ్ పత్రాల జాబితా",
  checklistSub: "మీ వద్ద సిద్ధంగా ఉన్న పత్రాలను ఎంచుకోండి.",
  added: "జోడించబడింది",
  notAdded: "జోడించలేదు",
  missingLaterStrip: "లేని పత్రాలను తర్వాత ట్రాకింగ్ పేజీలో జోడించవచ్చు.",

  estimateHeading: "రిపేర్ అంచనా (ఐచ్ఛికం)",
  estimateSub: "గ్యారేజ్ కొటేషన్ ఉంటే జోడించండి లేదా తర్వాత జోడించడానికి దాటవేయండి.",
  addAnotherLine: "+ మరో లైన్ జోడించండి",
  totalQuoted: "మొత్తం అంచనా",
  skipEstimate: "ఇప్పుడే దాటవేయండి — గ్యారేజ్ తర్వాత జోడిస్తుంది →",

  reviewHeading: "సమీక్ష & సమర్పణ",
  reviewSub: "క్లెయిమ్ పంపే ముందు వివరాలను సరిచూసుకోండి.",
  editBtn: "మార్చు",

  trackPageTitle: "మీ క్లెయిమ్ ట్రాక్ చేయండి",
  whatHappensNext: "తదుపరి ఏమి జరుగుతుంది?",
  claimProgress: "క్లెయిమ్ పురోగతి",
  nextAction: "తదుపరి చర్య",
  addRemainingDocs: "మిగిలిన పత్రాలు & ఫోటోలు జోడించండి",
  viewDetails: "వివరాలు చూడండి",
  hideDetails: "వివరాలు దాచండి",
  docsLabels: {
    RC: "రిజిస్ట్రేషన్ సర్టిఫికెట్ (RC)",
    DRIVING_LICENCE: "డ్రైవింగ్ లైసెన్స్",
    REPAIR_ESTIMATE: "గ్యారేజ్ రిపేర్ అంచనా",
    PHOTOS: "నష్టం ఫోటోలు",
    FIR: "పోలీస్ FIR కాపీ",
    BOTH_KEYS: "రెండు అసలు కీలు",
  },
};

const KN: TranslationDict = {
  trackShort: "ಟ್ರ್ಯಾಕ್",
  heroTitle: "ನಾವು ಸಹಾಯ ಮಾಡಲು ಇಲ್ಲಿದ್ದೇವೆ",
  heroSubtitle: "ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ ಕೆಲವೇ ನಿಮಿಷಗಳಲ್ಲಿ ಮೋಟಾರ್ ಕ್ಲೈಮ್ ದಾಖಲಿಸಿ ಅಥವಾ ಸ್ಥಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ.",
  fileClaimTitle: "ಹೊಸ ಕ್ಲೈಮ್ ದಾಖಲಿಸಿ",
  fileClaimDesc: "ಧ್ವನಿ ಇನ್‌ಪುಟ್, ಮಾರ್ಗದರ್ಶಿ ಹಂತಗಳು ಮತ್ತು ಫೋಟೋಗಳೊಂದಿಗೆ ಹಾನಿ ವರದಿ ಮಾಡಿ.",
  trackClaimTitle: "ನನ್ನ ಕ್ಲೈಮ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ",
  trackClaimDesc: "ಲೈವ್ ಸ್ಥಿತಿ, ಮುಂದಿನ ಹಂತಗಳನ್ನು ನೋಡಿ ಮತ್ತು ಬಾಕಿ ದಾಖಲೆಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.",
  guideTitle: "ಕ್ಲೈಮ್ ಮಾರ್ಗದರ್ಶಿ ಮತ್ತು ದಾಖಲೆ ಪಟ್ಟಿ",
  guideDesc: "ಅಪಘಾತ, ಗ್ಲಾಸ್, ಪ್ರವಾಹ ಅಥವಾ ಕಳ್ಳತನಕ್ಕೆ ಬೇಕಾದ ದಾಖಲೆಗಳನ್ನು ನೋಡಿ.",
  draftBannerTitle: "ಅಪೂರ್ಣ ಕ್ಲೈಮ್ ಡ್ರಾಫ್ಟ್",
  resumeDraft: "ಮುಂದುವರಿಸಿ",
  discard: "ತೆಗೆದುಹಾಕಿ",

  backHome: "ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ",
  verifyEyebrow: "ಪಾಲಿಸಿ ಪರಿಶೀಲನೆ",
  verifyTitle: "ನಿಮ್ಮ ಪಾಲಿಸಿಯನ್ನು ಹುಡುಕಿ",
  verifySub: "ವ್ಯಾಪ್ತಿಯನ್ನು ಖಚಿತಪಡಿಸಲು ಪಾಲಿಸಿ ಸಂಖ್ಯೆ ಮತ್ತು ವಾಹನ ನೋಂದಣಿ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.",
  trackLookupEyebrow: "ಕ್ಲೈಮ್ ಹುಡುಕಾಟ",
  trackLookupTitle: "ನಿಮ್ಮ ಕ್ಲೈಮ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ",
  trackLookupSub: "ನಿಮ್ಮ ಕ್ಲೈಮ್ ಉಲ್ಲೇಖ, ಪಾಲಿಸಿ ಸಂಖ್ಯೆ ಮತ್ತು ವಾಹನ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.",
  claimRefLabel: "ಕ್ಲೈಮ್ ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ",
  policyNoLabel: "ಪಾಲಿಸಿ ಸಂಖ್ಯೆ",
  regNoLabel: "ವಾಹನ ನೋಂದಣಿ ಸಂಖ್ಯೆ",
  regHint: "ಹೈಫನ್‌ಗಳೊಂದಿಗೆ ಅಥವಾ ಇಲ್ಲದೆ ನಮೂದಿಸಿ (KA-03-LM-4321 ಅಥವಾ KA03LM4321)",
  verifyContinue: "ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಮುಂದುವರಿಯಿರಿ",
  verifying: "ಪಾಲಿಸಿ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…",
  viewStatus: "ಕ್ಲೈಮ್ ಸ್ಥಿತಿ ನೋಡಿ",
  findingClaim: "ಕ್ಲೈಮ್ ಹುಡುಕಲಾಗುತ್ತಿದೆ…",
  switchToTrack: "ಈಗಾಗಲೇ ದಾಖಲಿಸಿದ್ದೀರಾ? ಕ್ಲೈಮ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ",
  switchToFile: "ಹೊಸ ಕ್ಲೈಮ್ ಪ್ರಾರಂಭಿಸಬೇಕೆ? ಇಲ್ಲಿ ಕ್ಲಿಕ್ ಮಾಡಿ",

  steps: ["ಘಟನೆ", "ಗ್ಯಾರೇಜ್", "ಘೋಷಣೆಗಳು", "ದಾಖಲೆಗಳು ಮತ್ತು ಫೋಟೋಗಳು", "ಅಂದಾಜು", "ಪರಿಶೀಲನೆ"],
  stepOf: (s, t, n) => `ಹಂತ ${s} / ${t} · ${n}`,
  continueBtn: "ಮುಂದುವರಿಯಿರಿ",
  submitClaim: "ಕ್ಲೈಮ್ ಸಲ್ಲಿಸಿ",
  submittingClaim: "ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ…",

  incidentHeading: "ಏನಾಯಿತು ಎಂದು ತಿಳಿಸಿ",
  incidentSub: "ಕಾರಿನ ಹಾನಿಗೊಳಗಾದ ಭಾಗವನ್ನು ಆಯ್ಕೆಮಾಡಿ, ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ.",
  typeOfIncident: "ಘಟನೆಯ ಪ್ರಕಾರ",
  whatToChoose: "ಯಾವುದನ್ನು ಆರಿಸಬೇಕು?",
  incidentDateLabel: "ಘಟನೆಯ ದಿನಾಂಕ",
  today: "ಇಂದು",
  yesterday: "ನಿನ್ನೆ",
  describeLabel: "ಏನಾಯಿತು ಎಂದು ವಿವರಿಸಿ",
  describeHint: "ಎಲ್ಲಿ ನಡೆಯಿತು ಮತ್ತು ಯಾವ ಭಾಗಗಳಿಗೆ ಹಾನಿಯಾಗಿದೆ ಎಂದು ತಿಳಿಸಿ.",
  incidentTypes: {
    accident: { label: "ಅಪಘಾತ", hint: "ಡಿಕ್ಕಿ ಅಥವಾ ಬಾಹ್ಯ ಹಾನಿ" },
    glass: { label: "ಗಾಜು ಒಡೆಯುವಿಕೆ", hint: "ವಿಂಡ್‌ಶೀಲ್ಡ್ ಅಥವಾ ಕಿಟಕಿ ಗಾಜು" },
    flood: { label: "ಪ್ರವಾಹ / ನೀರು", hint: "ಮಳೆ ಅಥವಾ ನೀರಿನಿಂದ ಹಾನಿ" },
    theft: { label: "ಕಳ್ಳತನ", hint: "ವಾಹನ ಕಳ್ಳತನವಾಗಿದೆ" },
  },

  voiceStart: "ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ",
  voiceStop: "ರೆಕಾರ್ಡಿಂಗ್ ನಿಲ್ಲಿಸಿ",
  voiceRequesting: "ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನೀಡಿ…",
  voiceListening: "ಕೇಳುತ್ತಿದ್ದೇವೆ… ಸ್ಪಷ್ಟವಾಗಿ ಮಾತನಾಡಿ",
  voiceProcessing: "ಪಠ್ಯ ಸಿದ್ಧವಾಗುತ್ತಿದೆ…",
  voiceDisclosure: (loc) =>
    `ಧ್ವನಿ ಇನ್‌ಪುಟ್ ನಿಮ್ಮ ಬ್ರೌಸರ್‌ನ ಸ್ಪೀಚ್ ಸೇವೆಯನ್ನು (${loc}) ಬಳಸುತ್ತದೆ. ClaimDesk ಕಚ್ಚಾ ಆಡಿಯೊವನ್ನು ಉಳಿಸುವುದಿಲ್ಲ.`,
  voiceUnsupported: "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.",
  voiceInsecureContext:
    "ಮೊಬೈಲ್‌ನಲ್ಲಿ ಮೈಕ್ ಬಳಸಲು HTTPS (ಅಥವಾ localhost) ಅಗತ್ಯವಿದೆ. HTTPS ಮೂಲಕ ತೆರೆಯಿರಿ ಅಥವಾ ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.",
  voicePermissionDenied:
    "ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ. ಅಡ್ರೆಸ್ ಬಾರ್ ಬಳಿಯ ಐಕಾನ್‌ನಲ್ಲಿ ಮೈಕ್ ಅನುಮತಿ ನೀಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  voiceRetry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
  voiceErrorGeneric: "ಮಾತು ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.",
  voiceReviewNote: "ಮುಂದುವರಿಯುವ ಮೊದಲು ಮೇಲಿನ ವಿವರವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಅಗತ್ಯವಿದ್ದರೆ ತಿದ್ದುಪಡಿ ಮಾಡಿ.",
  voiceConfirmed: "ಪರಿಶೀಲಿಸಲಾಗಿದೆ",
  voiceTranslateBtn: "ಇಂಗ್ಲಿಷ್‌ಗೆ ಅನುವಾದಿಸಿ",
  voiceTranslating: "ಇಂಗ್ಲಿಷ್‌ಗೆ ಅನುವಾದಿಸಲಾಗುತ್ತಿದೆ…",
  voiceEnglishLabel: "ಇಂಗ್ಲಿಷ್ ಅನುವಾದ (English)",
  voiceUseEnglish: "ಇಂಗ್ಲಿಷ್ ಪಠ್ಯ ಬಳಸಿ",
  voiceTranslateUnconfigured:
    "ಸರ್ವರ್ ಅನುವಾದ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ (TRANSLATION_API_KEY ಕಾನ್ಫಿಗರ್ ಆಗಿಲ್ಲ). ನಿಮ್ಮ ಮೂಲ ವಿವರವು ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಯುತ್ತದೆ.",
  voiceTranslateFailed: "ಈಗ ಅನುವಾದಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ನಿಮ್ಮ ಮೂಲ ಪಠ್ಯ ಸುರಕ್ಷಿತವಾಗಿದೆ.",

  garageHeading: "ರಿಪೇರಿ ಗ್ಯಾರೇಜ್ ಆಯ್ಕೆಮಾಡಿ",
  garageSub: "ನೆಟ್‌ವರ್ಕ್ ಗ್ಯಾರೇಜ್‌ಗಳಲ್ಲಿ ನಗದು ರಹಿತ ರಿಪೇರಿ ಲಭ್ಯವಿದೆ. ಇತರ ಗ್ಯಾರೇಜ್‌ಗಳಲ್ಲಿ ಮರುಪಾವತಿ ಇರುತ್ತದೆ.",
  garageSearchPlaceholder: "ಗ್ಯಾರೇಜ್ ಅಥವಾ ನಗರ ಹುಡುಕಿ…",
  cashlessOnly: "ಕ್ಯಾಶ್‌ಲೆಸ್ ಮಾತ್ರ",
  garageUndecided: "ನಾನು ಇನ್ನೂ ಗ್ಯಾರೇಜ್ ಆಯ್ಕೆ ಮಾಡಿಲ್ಲ",
  garageUndecidedSub: "ಈಗ ಮುಂದುವರಿಯಿರಿ ಮತ್ತು ನಂತರ ಗ್ಯಾರೇಜ್ ಸೇರಿಸಿ.",
  decideLater: "ನಂತರ ಆಯ್ಕೆಮಾಡಿ",
  cashless: "ಕ್ಯಾಶ್‌ಲೆಸ್",
  reimburse: "ಮರುಪಾವತಿ",

  declHeading: "ಘಟನೆ ಘೋಷಣೆಗಳು",
  declSub: "ಘಟನೆಯ ಬಗ್ಗೆ ನಿಮಗೆ ತಿಳಿದಿರುವಂತೆ ನಿಖರವಾಗಿ ಉತ್ತರಿಸಿ.",
  causeLabel: "ಹಾನಿಯ ಮುಖ್ಯ ಕಾರಣ",
  qLicence: "ಚಾಲಕನ ಬಳಿ ಮಾನ್ಯವಾದ ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್ ಇತ್ತೇ?",
  qLicenceSub: "ಘಟನೆಯ ಸಮಯದಲ್ಲಿ ಮಾನ್ಯ ಲೈಸೆನ್ಸ್ ಅಗತ್ಯವಿದೆ",
  qAlcohol: "ಮದ್ಯ ಅಥವಾ ಮಾದಕ ದ್ರವ್ಯಗಳು ಒಳಗೊಂಡಿದ್ದವೇ?",
  qAlcoholSub: "ವಾಹನ ಚಲಾಯಿಸುತ್ತಿದ್ದ ವ್ಯಕ್ತಿಗೆ ಅನ್ವಯಿಸುತ್ತದೆ",
  qCommercial: "ವಾಹನವನ್ನು ವಾಣಿಜ್ಯ ಬಳಕೆಗೆ ಉಪಯೋಗಿಸಲಾಗುತ್ತಿತ್ತೇ?",
  qCommercialSub: "ಉದಾಹರಣೆಗೆ ಟ್ಯಾಕ್ಸಿ ಅಥವಾ ಸರಕು ಸಾಗಣೆ",
  yes: "ಹೌದು",
  no: "ಇಲ್ಲ",

  evidenceHeading: "ಹಾನಿ ಫೋಟೋಗಳನ್ನು ಸೇರಿಸಿ",
  evidenceSub: "ವೇಗವಾದ ಪರಿಶೀಲನೆಗಾಗಿ ಹಾನಿಯ ಸ್ಪಷ್ಟ ಫೋಟೋಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.",
  uploadedPhotos: "ಅಪ್‌ಲೋಡ್ ಮಾಡಿದ ಫೋಟೋಗಳು",
  addMore: "ಇನ್ನಷ್ಟು ಸೇರಿಸಿ",
  takePhoto: "ಫೋಟೋ ತೆಗೆಯಿರಿ",
  chooseGallery: "ಗ್ಯಾಲರಿಯಿಂದ ಆರಿಸಿ",
  checklistHeading: "ಕ್ಲೈಮ್ ದಾಖಲೆಗಳ ಪಟ್ಟಿ",
  checklistSub: "ನಿಮ್ಮ ಬಳಿ ಸಿದ್ಧವಿರುವ ದಾಖಲೆಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ.",
  added: "ಸೇರಿಸಲಾಗಿದೆ",
  notAdded: "ಸೇರಿಸಿಲ್ಲ",
  missingLaterStrip: "ಬಾಕಿ ಇರುವ ದಾಖಲೆಗಳನ್ನು ನಂತರ ಟ್ರ್ಯಾಕಿಂಗ್ ಪುಟದಿಂದ ಸೇರಿಸಬಹುದು.",

  estimateHeading: "ರಿಪೇರಿ ಅಂದಾಜು (ಐಚ್ಛಿಕ)",
  estimateSub: "ಗ್ಯಾರೇಜ್ ಕೊಟೇಶನ್ ಇದ್ದರೆ ಸೇರಿಸಿ ಅಥವಾ ನಂತರ ಸೇರಿಸಲು ಬಿಟ್ಟುಬಿಡಿ.",
  addAnotherLine: "+ ಮತ್ತೊಂದು ಸಾಲು ಸೇರಿಸಿ",
  totalQuoted: "ಒಟ್ಟು ಅಂದಾಜು",
  skipEstimate: "ಈಗ ಬಿಟ್ಟುಬಿಡಿ — ಗ್ಯಾರೇಜ್ ನಂತರ ಸೇರಿಸುತ್ತದೆ →",

  reviewHeading: "ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಸಲ್ಲಿಸಿ",
  reviewSub: "ಕ್ಲೈಮ್ ಕಳುಹಿಸುವ ಮೊದಲು ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.",
  editBtn: "ತಿದ್ದುಪಡಿ",

  trackPageTitle: "ನಿಮ್ಮ ಕ್ಲೈಮ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ",
  whatHappensNext: "ಮುಂದೆ ಏನಾಗುತ್ತದೆ?",
  claimProgress: "ಕ್ಲೈಮ್ ಪ್ರಗತಿ",
  nextAction: "ಮುಂದಿನ ಕ್ರಮ",
  addRemainingDocs: "ಬಾಕಿ ದಾಖಲೆಗಳು ಮತ್ತು ಫೋಟೋಗಳನ್ನು ಸೇರಿಸಿ",
  viewDetails: "ವಿವರಗಳನ್ನು ನೋಡಿ",
  hideDetails: "ವಿವರಗಳನ್ನು ಮರೆಮಾಡಿ",
  docsLabels: {
    RC: "ನೋಂದಣಿ ಪ್ರಮಾಣಪತ್ರ (RC)",
    DRIVING_LICENCE: "ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್",
    REPAIR_ESTIMATE: "ಗ್ಯಾರೇಜ್ ರಿಪೇರಿ ಅಂದಾಜು",
    PHOTOS: "ಹಾನಿ ಫೋಟೋಗಳು",
    FIR: "ಪೊಲೀಸ್ FIR ಪ್ರತಿ",
    BOTH_KEYS: "ಎರಡೂ ಮೂಲ ಕೀಗಳು",
  },
};

export const DICTIONARIES: Record<LanguageCode, TranslationDict> = {
  en: EN,
  hi: HI,
  te: TE,
  kn: KN,
};

export function getSpeechLocale(lang: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === lang)?.speechLocale ?? "en-IN";
}
