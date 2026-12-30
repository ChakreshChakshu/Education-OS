// Comprehensive catalog of accredited academic courses offered by partner institutions across Education-OS

export const FALLBACK_INSTITUTIONS = [
  {
    id: "apex-sys",
    name: "Apex University System",
    slug: "apex-main",
    branch: "Main Campus",
    city: "Cambridge, MA",
    badge: "Ivy League Tier",
    primaryColor: "#5b12ed",
    description: "Global research university recognized for systems engineering, distributed computing, and autonomous infrastructure.",
    courseCount: 2
  },
  {
    id: "skillyards-sys",
    name: "Skillyards Academy of Technology",
    slug: "skillyards",
    branch: "Innovation Hub",
    city: "Bengaluru, IN",
    badge: "Industry Leader",
    primaryColor: "#2563eb",
    description: "Premier engineering academy pioneering modern full-stack web platforms, microservice architectures, and enterprise engineering.",
    courseCount: 1
  },
  {
    id: "nema-sys",
    name: "Nema Institute of Computing & AI",
    slug: "nem",
    branch: "AI Research Center",
    city: "San Francisco, CA",
    badge: "Top AI Center",
    primaryColor: "#7c3aed",
    description: "Specialized computer science and neural cognition institute leading autonomous agent systems and machine intelligence.",
    courseCount: 1
  },
  {
    id: "med-sys",
    name: "School of Medicine & Health Sciences",
    slug: "apex-med",
    branch: "Medical Campus",
    city: "Boston, MA",
    badge: "Clinical Excellence",
    primaryColor: "#059669",
    description: "Autonomous academic medical center training doctors and health informatics professionals with strict clinical schema isolation.",
    courseCount: 1
  },
  {
    id: "aero-sys",
    name: "Institute of Aerospace & Orbital Engineering",
    slug: "apex-aero",
    branch: "Spaceflight Lab",
    city: "Pasadena, CA",
    badge: "Deep Space Lab",
    primaryColor: "#0284c7",
    description: "World-class aerospace institute specializing in satellite telemetry, orbital mechanics, and autonomous spacecraft navigation.",
    courseCount: 1
  },
  {
    id: "law-sys",
    name: "School of Law & Global Governance",
    slug: "apex-law",
    branch: "Law Center",
    city: "Washington, DC",
    badge: "Juris Tier",
    primaryColor: "#475569",
    description: "Distinguished legal center focusing on digital privacy, IP rights, cybersecurity jurisprudence, and international trade law.",
    courseCount: 1
  }
];

// Helper to look up institution by slug or id with fallback
export function findInstitutionBySlug(slugOrId) {
  if (!slugOrId) return null;
  const s = slugOrId.toLowerCase().trim();

  // 1. Search in static/default institutions
  const staticFound = FALLBACK_INSTITUTIONS.find(
    (inst) => inst.slug?.toLowerCase() === s || inst.id?.toLowerCase() === s
  );
  if (staticFound) return staticFound;

  // 2. Search in custom institutions registered in this browser
  if (typeof window !== "undefined") {
    try {
      const stored = JSON.parse(localStorage.getItem("eos_custom_institutions") || "[]");
      const custom = stored.find(
        (inst) => inst.slug?.toLowerCase() === s || inst.id?.toLowerCase() === s
      );
      if (custom) return custom;
    } catch (e) {}
  }

  return null;
}

// Helper to persist a newly registered institution into browser storage for instant website generation
export function saveCustomInstitution(instData) {
  if (typeof window === "undefined" || !instData?.slug) return;
  try {
    const stored = JSON.parse(localStorage.getItem("eos_custom_institutions") || "[]");
    const filtered = stored.filter((i) => i.slug?.toLowerCase() !== instData.slug?.toLowerCase());
    filtered.unshift(instData);
    localStorage.setItem("eos_custom_institutions", JSON.stringify(filtered));
  } catch (e) {}
}
