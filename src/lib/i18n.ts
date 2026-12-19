import type { SupportedLanguage } from '../../server/types.ts';

export const UI_STRINGS: Record<
  SupportedLanguage,
  {
    navMap: string;
    navPlan: string;
    navTickets: string;
    navAssistant: string;
    navConsoles: string;
    searchPlaceholder: string;
    signIn: string;
    signOut: string;
    demoBanner: string;
    liveTracking: string;
    mapView: string;
    listView: string;
    locateMe: string;
    bookTicket: string;
    askAssistant: string;
    emergencyTitle: string;
  }
> = {
  en: {
    navMap: 'Live Map',
    navPlan: 'Journey Plan',
    navTickets: 'Tickets',
    navAssistant: 'Assistant',
    navConsoles: 'Consoles',
    searchPlaceholder: 'Search city, district, route, bus, or operator…',
    signIn: 'Sign In',
    signOut: 'Sign Out',
    demoBanner: 'Demo Mode · Sample Karnataka (31 districts) & Mysuru bus timetables (Driver GPS overrides when active)',
    liveTracking: 'Live Tracking',
    mapView: 'Map',
    listView: 'List',
    locateMe: 'My Location',
    bookTicket: 'Book Ticket',
    askAssistant: 'Ask about Karnataka or Mysuru buses, timings, fares, or crowds…',
    emergencyTitle: 'Emergency & Safety Helplines',
  },
  kn: {
    navMap: 'ನೇರ ನಕ್ಷೆ',
    navPlan: 'ಪ್ರಯಾಣ ಯೋಜನೆ',
    navTickets: 'ಟಿಕೆಟ್‌ಗಳು',
    navAssistant: 'ಸಹಾಯಕ',
    navConsoles: 'ಕನ್ಸೋಲ್‌ಗಳು',
    searchPlaceholder: 'ಮಾರ್ಗ, ಬಸ್ ಸಂಖ್ಯೆ, ನಿಲ್ದಾಣ ಹುಡುಕಿ…',
    signIn: 'ಸೈನ್ ಇನ್',
    signOut: 'ಸೈನ್ ಔಟ್',
    demoBanner: 'ಡೆಮೊ ಮೋಡ್ · ಕರ್ನಾಟಕ (31 ಜಿಲ್ಲೆಗಳು) & ಮೈಸೂರು ಮಾದರಿ ಬಸ್ ವೇಳಾಪಟ್ಟಿ',
    liveTracking: 'ನೇರ ಟ್ರ್ಯಾಕಿಂಗ್',
    mapView: 'ನಕ್ಷೆ',
    listView: 'ಪಟ್ಟಿ',
    locateMe: 'ನನ್ನ ಸ್ಥಳ',
    bookTicket: 'ಟಿಕೆಟ್ ಬುಕ್ ಮಾಡಿ',
    askAssistant: 'ಕರ್ನಾಟಕ / ಮೈಸೂರು ಬಸ್ ಸಮಯ, ದರ ಅಥವಾ ಜನಸಂದಣಿ ಬಗ್ಗೆ ಕೇಳಿ…',
    emergencyTitle: 'ತುರ್ತು ಮತ್ತು ಸುರಕ್ಷತಾ ಸಹಾಯವಾಣಿಗಳು',
  },
  hi: {
    navMap: 'लाइव मैप',
    navPlan: 'यात्रा योजना',
    navTickets: 'टिकट',
    navAssistant: 'सहायक',
    navConsoles: 'कंसोल',
    searchPlaceholder: 'रूट, बस नंबर, स्टॉप या ऑपरेटर खोजें…',
    signIn: 'साइन इन',
    signOut: 'साइन आउट',
    demoBanner: 'डेमो मोड · कर्नाटक (31 जिले) और मैसूरु सैंपल बस समय-सारणी',
    liveTracking: 'लाइव ट्रैकिंग',
    mapView: 'मैप',
    listView: 'सूची',
    locateMe: 'मेरा स्थान',
    bookTicket: 'टिकट बुक करें',
    askAssistant: 'कर्नाटक या मैसूरु बसों, समय, किराया या भीड़ के बारे में पूछें…',
    emergencyTitle: 'आपातकालीन और सुरक्षा हेल्पलाइन',
  },
};

export function speakText(text: string, lang: SupportedLanguage) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang === 'kn' ? 'kn-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
    utter.rate = 0.96;
    window.speechSynthesis.speak(utter);
  } catch {
    // Graceful no-op on browsers without speech synthesis
  }
}

export function formatRelativeAge(iso: string | null): string {
  if (!iso) return 'Unavailable';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.round(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  return `${hr}h ago`;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
