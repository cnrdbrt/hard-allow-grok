/**
 * NLP → Lusha prospecting brief (ES/EN). No API calls.
 */
export function parseNlp(text) {
  const t = String(text || '').trim();
  const low = t.toLowerCase();

  const titles = [];
  const addTitles = (...xs) => {
    for (const x of xs) if (!titles.includes(x)) titles.push(x);
  };

  if (/\bcisos?\b|chief information security|seguridad de la inform/i.test(t)) {
    addTitles('CISO', 'Chief Information Security Officer', 'Head of Information Security', 'Head of Cybersecurity');
  }
  if (/\bcto\b|chief technology/i.test(t)) addTitles('CTO', 'Chief Technology Officer');
  if (/\bcfo\b|chief financial/i.test(t)) addTitles('CFO', 'Chief Financial Officer');
  if (/\bceo\b|director general\b/i.test(t)) addTitles('CEO', 'Chief Executive Officer');
  if (/compliance|cumplimiento|aml|plaft|kyc/i.test(low)) {
    addTitles('Head of Compliance', 'Chief Compliance Officer', 'AML Officer', 'Head of AML');
  }
  if (/fraud|fraude|chargeback/i.test(low)) {
    addTitles('Head of Fraud', 'Fraud Manager', 'Director of Fraud');
  }
  if (/legal|abogad|general counsel|jurídic|juridic/i.test(low)) {
    addTitles('General Counsel', 'Head of Legal', 'Chief Legal Officer');
  }
  if (/\bhr\b|talent|rrhh|recursos humanos/i.test(low)) addTitles('CHRO', 'Head of Talent', 'HR Director');
  if (/sales|ventas|comercial/i.test(low) && !/compliance/.test(low)) {
    addTitles('VP Sales', 'Head of Sales', 'Director of Sales');
  }
  if (/security|seguridad/i.test(low) && titles.length === 0) {
    addTitles('CISO', 'Head of Security');
  }
  if (/vp engineering|vp of engineering|cto|ingenier/i.test(low) && /engineer|ingenier/i.test(low)) {
    addTitles('VP Engineering', 'VP of Engineering', 'Head of Engineering');
  }

  const departments = [];
  if (/sales|ventas/.test(low)) departments.push('Sales');
  if (/engineer|ingenier|tech|tecnolog/.test(low)) departments.push('Engineering');
  if (/legal|jurid/.test(low)) departments.push('Legal');
  if (/financ|cfo/.test(low)) departments.push('Finance');
  if (/market|comunic/.test(low)) departments.push('Marketing');

  let countries = [];
  if (/\bargentina\b|\bar\b|caba|buenos aires|argentin/i.test(t)) countries = ['AR'];
  else if (/\bm[eé]xico\b|\bmx\b/i.test(t)) countries = ['MX'];
  else if (/\bbrazil\b|\bbrasil\b|\bbr\b/i.test(t)) countries = ['BR'];
  else if (/\bunited states\b|\busa\b|\bu\.s\.\b|\bus\b/i.test(t)) countries = ['US'];
  else if (/\buk\b|united kingdom|inglaterra/i.test(t)) countries = ['GB'];
  else if (/\bspain\b|\bespaña\b|\bes\b/i.test(t) && !/estados unidos/i.test(low)) countries = ['ES'];

  const industries = [];
  const keywords = [];
  if (/banco|bank|banca/i.test(low)) {
    industries.push('Banking');
    keywords.push('banking', 'bank');
  }
  if (/fintech/i.test(low)) {
    industries.push('Financial Services');
    keywords.push('fintech');
  }
  if (/insur|seguro/i.test(low)) {
    industries.push('Insurance');
    keywords.push('insurance');
  }
  if (/crypto|bitcoin|web3/i.test(low)) keywords.push('crypto', 'blockchain');
  if (/\bsaas\b|software/i.test(low)) industries.push('Software', 'SaaS');
  if (/energi/i.test(low)) industries.push('Energy');

  let intent = 'general';
  if (/incident|breach|ransom|incidente/i.test(low)) intent = 'incident';
  else if (/fraud|fraude|aml/i.test(low)) intent = 'fraud';
  else if (/legal|regulator|abogad/i.test(low)) intent = 'legal';
  else if (/partner|alianza|vendor/i.test(low)) intent = 'partnership';
  else if (/prensa|press|media/i.test(low)) intent = 'comms';

  const grokSearch = [
    countries[0] ? `top ${keywords[0] || industries[0] || 'companies'} ${countries[0]} official sites` : null,
    `${keywords.join(' ') || industries.join(' ')} companies ${countries.join(' ')} list domain`.trim(),
  ].filter(Boolean);

  return {
    raw: t,
    intent,
    titles,
    departments,
    countries,
    industries,
    keywords,
    grokSearch,
    lushaHint: titles.length || departments.length || industries.length || keywords.length,
  };
}

export function toProspectBody(brief, { size = 10, domains = [], companyNames = [] } = {}) {
  const contactsInclude = {};
  if (brief.titles?.length) contactsInclude.jobTitles = brief.titles;
  if (brief.departments?.length && !brief.titles?.length) contactsInclude.departments = brief.departments;
  if (brief.countries?.length) contactsInclude.countries = brief.countries;

  const companiesInclude = {};
  if (domains.length) companiesInclude.domains = domains;
  if (companyNames.length) companiesInclude.names = companyNames;
  if (brief.industries?.length) companiesInclude.industriesLabels = brief.industries;
  if (brief.keywords?.length) companiesInclude.keywords = brief.keywords;

  const filters = { contacts: { include: contactsInclude } };
  if (Object.keys(companiesInclude).length) filters.companies = { include: companiesInclude };

  return {
    pagination: { page: 0, size: Math.min(25, Math.max(1, Number(size) || 10)) },
    filters,
    options: { maxContactsPerCompany: 2 },
  };
}
