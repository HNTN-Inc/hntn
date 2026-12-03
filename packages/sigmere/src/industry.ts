/**
 * Industry list v1 and the mapping to it: Google Business Profile category first, then the
 * site's schema.org type, then the words on the site. Claude refines the text step later
 * (with this same fixed label list) once ANTHROPIC_API_KEY is set.
 */
export interface IndustryDef {
  group: string;
  key: string;
  label: string;
  /** Google Places types / GBP category words that mean this industry */
  gbp: RegExp;
  /** schema.org @type values */
  schema?: RegExp;
  /** words on the page */
  words: RegExp;
  /** services we can name for it (display label → pattern) */
  services: [string, RegExp][];
}

export const INDUSTRY_DEFS: IndustryDef[] = [
  { group: "home_services", key: "plumbing", label: "Plumbing", gbp: /plumb/i, schema: /Plumber/, words: /\bplumb(er|ers|ing)\b|drain cleaning|water heater|sump pump/gi,
    services: [["Drain cleaning", /drain clean|clogged drain|blocked drain/i], ["Water heaters", /water heater|hot water tank|tankless/i], ["Leak repair", /leak/i], ["Sump pumps", /sump pump/i], ["Sewer lines", /sewer/i], ["Emergency plumbing", /emergency/i], ["Backflow", /backflow/i]] },
  { group: "home_services", key: "hvac", label: "Heating and cooling", gbp: /hvac|heating|air_condition|air conditioning|furnace/i, schema: /HVACBusiness/, words: /\bhvac\b|furnace|air condition(ing|er)|heat pump|ductless|\bboiler\b/gi,
    services: [["Furnaces", /furnace/i], ["Air conditioning", /air condition/i], ["Heat pumps", /heat pump/i], ["Ductless", /ductless|mini.?split/i], ["Boilers", /boiler/i], ["Duct cleaning", /duct clean/i], ["Maintenance plans", /maintenance plan|tune.?up/i]] },
  { group: "home_services", key: "electrical", label: "Electrician", gbp: /electrician|electrical/i, schema: /Electrician/, words: /\belectrician(s)?\b|electrical (service|contractor|repair)|panel upgrade|ev charger/gi,
    services: [["Panel upgrades", /panel upgrade|electrical panel/i], ["EV chargers", /ev charg/i], ["Lighting", /lighting|pot lights?/i], ["Wiring", /rewir|wiring/i], ["Generators", /generator/i]] },
  { group: "home_services", key: "roofing", label: "Roofing", gbp: /roof/i, schema: /RoofingContractor/, words: /\broof(er|ers|ing)?\b|shingle|eavestrough|gutter/gi,
    services: [["Roof replacement", /roof replace|re.?roof/i], ["Roof repair", /roof repair/i], ["Flat roofs", /flat roof/i], ["Gutters", /gutter|eavestrough/i], ["Skylights", /skylight/i]] },
  { group: "home_services", key: "renovation", label: "Renovation", gbp: /general_contractor|contractor|remodel|renovat/i, schema: /GeneralContractor|HomeAndConstructionBusiness/, words: /renovat(ion|ions|e)|remodel|basement finish|kitchen reno|bathroom reno|contractor/gi,
    services: [["Kitchens", /kitchen/i], ["Bathrooms", /bathroom/i], ["Basements", /basement/i], ["Additions", /addition/i], ["Decks", /\bdecks?\b/i], ["Flooring", /flooring/i]] },
  { group: "home_services", key: "cleaning", label: "Cleaning", gbp: /clean/i, schema: /HouseCleaning/, words: /cleaning (service|company)|maid|janitorial|deep clean|carpet clean/gi,
    services: [["House cleaning", /house clean|home clean|residential clean/i], ["Office cleaning", /office clean|commercial clean|janitorial/i], ["Deep cleaning", /deep clean/i], ["Move-out cleaning", /move.?(in|out) clean/i], ["Carpet cleaning", /carpet clean/i]] },
  { group: "home_services", key: "landscaping", label: "Landscaping", gbp: /landscap|lawn|gardener|tree_service/i, words: /landscap(e|ing|er)|lawn (care|mowing)|interlock|hardscap|snow removal/gi,
    services: [["Lawn care", /lawn/i], ["Interlock", /interlock|paver/i], ["Snow removal", /snow/i], ["Tree service", /tree (removal|service|trimming)/i], ["Garden design", /garden/i]] },
  { group: "home_services", key: "pest", label: "Pest control", gbp: /pest|exterminat/i, words: /pest control|extermin|rodent|bed ?bugs|wasp|termite/gi,
    services: [["Rodents", /rodent|mice|rats?\b/i], ["Bed bugs", /bed ?bug/i], ["Wasps", /wasp|hornet/i], ["Ants", /\bants?\b/i], ["Wildlife", /wildlife|raccoon|squirrel/i]] },
  { group: "clinics", key: "physio", label: "Physiotherapy clinic", gbp: /physiotherap|physical_therap|physical therap/i, schema: /Physiotherapy/, words: /physiotherap(y|ist|ists)|\bphysio\b|physical therap(y|ist)|rehab(ilitation)?/gi,
    services: CLINIC_SERVICES() },
  { group: "clinics", key: "chiro", label: "Chiropractic clinic", gbp: /chiropract/i, words: /chiropract(ic|or|ors)|spinal adjust/gi, services: CLINIC_SERVICES() },
  { group: "clinics", key: "massage", label: "Massage therapy", gbp: /massage/i, words: /registered massage|massage therap(y|ist)|\brmt\b/gi, services: CLINIC_SERVICES() },
  { group: "clinics", key: "dental", label: "Dental clinic", gbp: /dentist|dental/i, schema: /Dentist/, words: /dentist(ry)?|dental|orthodont|invisalign|teeth whitening|hygienist/gi,
    services: [["Cleanings", /cleaning|hygien/i], ["Invisalign", /invisalign|clear aligner/i], ["Implants", /implant/i], ["Whitening", /whitening/i], ["Emergency dental", /emergency/i], ["Crowns", /crown/i], ["Root canals", /root canal/i]] },
  { group: "clinics", key: "medspa", label: "Med spa", gbp: /medical_spa|med spa|skin_care|aesthetic|cosmetic/i, schema: /DaySpa|HealthAndBeautyBusiness/, words: /med ?spa|botox|filler|laser hair|microneedling|hydrafacial|aesthetic/gi,
    services: [["Botox", /botox|neurotoxin/i], ["Fillers", /filler/i], ["Laser hair removal", /laser hair/i], ["Microneedling", /microneedl/i], ["HydraFacial", /hydrafacial/i], ["Chemical peels", /peel/i]] },
  { group: "clinics", key: "optometry", label: "Optometry", gbp: /optometr|optician|eye_care/i, words: /optometr(ist|y)|eye exam|eyeglasses|contact lenses/gi,
    services: [["Eye exams", /eye exam/i], ["Glasses", /glasses|eyewear|frames/i], ["Contact lenses", /contact lens/i], ["Kids' eye exams", /children|kids/i]] },
  { group: "home_care", key: "home_care", label: "Home care", gbp: /home_health|home care|caregiver|senior/i, words: /home care|in.?home care|personal support worker|\bpsw\b|caregiver|senior care|companion care/gi,
    services: [["Personal care", /personal care/i], ["Companionship", /companion/i], ["Dementia care", /dementia|alzheimer/i], ["Respite care", /respite/i], ["Nursing", /nursing/i]] },
  { group: "auto_repair", key: "auto_repair", label: "Auto repair", gbp: /car_repair|auto|mechanic|tire/i, schema: /AutoRepair/, words: /auto repair|mechanic|oil change|brake(s)? (repair|service)|tire (change|shop)|collision/gi,
    services: [["Oil changes", /oil change/i], ["Brakes", /brake/i], ["Tires", /tire/i], ["Diagnostics", /diagnostic/i], ["Collision", /collision|body shop/i]] },
  { group: "legal", key: "legal", label: "Law firm", gbp: /lawyer|law_firm|attorney|legal/i, schema: /LegalService|Attorney/, words: /\blawyers?\b|law firm|barrister|solicitor|personal injury|family law|real estate law/gi,
    services: [["Personal injury", /personal injury/i], ["Family law", /family law|divorce/i], ["Real estate law", /real estate (law|closing)/i], ["Wills and estates", /wills?|estate/i], ["Criminal defence", /criminal/i], ["Immigration", /immigration/i]] },
  { group: "real_estate", key: "real_estate", label: "Real estate", gbp: /real_estate/i, schema: /RealEstateAgent/, words: /realtor|real estate (agent|team|brokerage)|homes for sale|listings|mls/gi,
    services: [["Buying", /\bbuy(ing|ers)?\b/i], ["Selling", /\bsell(ing|ers)?\b/i], ["Home valuation", /valuation|what'?s my home worth/i], ["Condos", /condo/i]] },
  { group: "ecommerce", key: "ecommerce", label: "Online store", gbp: /^store$|_store$|shopping/i, schema: /Store|OnlineStore/, words: /add to cart|shop now|free shipping|checkout/gi, services: [] },
];

function CLINIC_SERVICES(): [string, RegExp][] {
  return [
    ["Physiotherapy", /physiotherap|\bphysio\b/i], ["Chiropractic", /chiropract/i], ["Massage therapy", /massage/i], ["Acupuncture", /acupunct/i],
    ["Concussion care", /concussion/i], ["Vestibular therapy", /vestibular|vertigo|dizziness/i], ["Pelvic health", /pelvic/i], ["Sports injuries", /sports? (injur|physio|medicine)/i],
    ["Dry needling", /dry needl|\bimt\b/i], ["Shockwave", /shockwave/i], ["Orthotics", /orthotic/i], ["Kinesiology", /kinesiolog/i], ["Neuro rehab", /neuro(logical)? (rehab|physio)/i],
    ["Motor vehicle accidents", /motor vehicle|\bmva\b|car accident|icbc|\bwsib\b/i], ["Naturopathy", /naturopath/i], ["Counselling", /counsel|psycholog/i],
  ];
}

export interface IndustryMatch {
  group: string;
  key: string;
  label: string;
  from: "gbp" | "schema" | "text";
  score: number;
}

export const industryByKey = (key: string) => INDUSTRY_DEFS.find((d) => d.key === key) ?? null;

export function classifyIndustry(input: { gbpTypes: string[]; schemaTypes: string[]; title: string; text: string }): IndustryMatch | null {
  const pick = (d: IndustryDef, from: IndustryMatch["from"], score: number): IndustryMatch => ({ group: d.group, key: d.key, label: d.label, from, score });
  // 1. Google category (primary type first)
  for (const t of input.gbpTypes) {
    const d = INDUSTRY_DEFS.find((x) => x.gbp.test(t.replace(/_/g, " ")) || x.gbp.test(t));
    if (d) return pick(d, "gbp", 100);
  }
  // 2. schema.org type, when specific
  for (const t of input.schemaTypes) {
    const d = INDUSTRY_DEFS.find((x) => x.schema && x.schema.test(t));
    if (d) return pick(d, "schema", 90);
  }
  // 3. words: title/meta/headings count 5×, body text counts once per hit (capped)
  const scored = INDUSTRY_DEFS.map((d) => {
    const inTitle = (input.title.match(d.words) ?? []).length;
    const inText = Math.min((input.text.match(d.words) ?? []).length, 40);
    return { d, score: inTitle * 5 + inText };
  }).sort((a, b) => b.score - a.score);
  const [top, second] = scored;
  if (!top || top.score < 6) return null;
  // Too close to call between groups: say nothing rather than guess wrong.
  if (second && second.d.group !== top.d.group && second.score > top.score * 0.8) return null;
  return pick(top.d, "text", top.score);
}

/** Services we can name, from headings and menu links first, then repeated mentions in the text. */
export function servicesFor(key: string | null, pages: { url: string; headings: string[]; links: string[] }[], text: string): string[] {
  const def = key ? industryByKey(key) : null;
  if (!def || def.services.length === 0) return [];
  const navText = pages.flatMap((p) => [...p.headings, ...p.links]).join(" \n ");
  const found: string[] = [];
  for (const [label, re] of def.services) {
    const g = new RegExp(re.source, "gi");
    if (re.test(navText) || (text.match(g) ?? []).length >= 3) found.push(label);
  }
  return found.slice(0, 8);
}
