import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.OPENAPPLY_HOME = mkdtempSync(join(tmpdir(), "oa-match-"));
const db = await import("../src/db.js");
const m = await import("../src/match.js");
const profile = await import("../src/profile.js");

const job = (id: string, title: string, o: any = {}) => ({
  id: `greenhouse:x:${id}`, ats: "greenhouse" as const, boardSlug: "x", company: o.company ?? "Co", title,
  location: "New York, NY", remote: false, description: "We build things with TypeScript and React.", url: "u", applyUrl: "u",
  postedAt: new Date().toISOString(), ...o,
});
const full = (j: any) => ({ ...j, firstSeen: "", lastSeen: "", open: true });

test("scoring: title, keywords, location, exclusions, seniority, salary", () => {
  const p = { firstName: "J", lastName: "D", email: "e", targets: {
    titles: ["Forward Deployed Engineer"], keywords: ["typescript", "react"], locations: ["New York"], remoteOk: true,
    excludeCompanies: ["Evil"], excludeKeywords: ["clearance"], minSalary: 150000, seniority: ["senior"] } };
  const good = m.scoreJob(full(job("1", "Senior Forward Deployed Engineer", { salaryMax: 200000 })), p, undefined);
  const wrongTitle = m.scoreJob(full(job("2", "Account Executive")), p, undefined);
  assert.ok(good.score >= 85, String(good.score));
  assert.ok(good.score > wrongTitle.score + 30);
  assert.ok(good.reasons.some(r => /Title matches/.test(r)));
  assert.equal(m.scoreJob(full(job("3", "Forward Deployed Engineer", { company: "Evil Corp" })), p, undefined).score, 0);
  assert.equal(m.scoreJob(full(job("4", "Forward Deployed Engineer", { description: "Needs clearance" })), p, undefined).score, 0);
  const junior = m.scoreJob(full(job("5", "Junior Forward Deployed Engineer")), p, undefined);
  assert.ok(junior.reasons.some(r => /Seniority mismatch/.test(r)));
  const low = m.scoreJob(full(job("6", "Senior Forward Deployed Engineer", { salaryMax: 90000 })), p, undefined);
  assert.ok(low.score < good.score - 20 && low.reasons.some(r => /floor/.test(r)));
  const far = m.scoreJob(full(job("7", "Senior Forward Deployed Engineer", { location: "Berlin" })), p, undefined);
  assert.ok(far.score < good.score - 10);
});

test("listMatches searches per target title and sorts", () => {
  db.upsertJobs([job("a", "Forward Deployed Engineer"), job("b", "Solutions Engineer", { description: "Python only" }),
    job("c", "Office Manager", { description: "Run the office" })]);
  for (let i = 0; i < 300; i++) db.upsertJobs([job(`f${i}`, `Warehouse Associate ${i}`, { description: "boxes" })]);
  profile.saveProfile({ firstName: "J", lastName: "D", email: "e", targets: { titles: ["Forward Deployed Engineer", "Solutions Engineer"], keywords: ["typescript"] } });
  const r = m.listMatches({ limit: 5 });
  assert.equal(r[0].job.title, "Forward Deployed Engineer");
  assert.ok(r.some(x => x.job.title === "Solutions Engineer"));
  assert.ok(!r.some(x => x.job.title === "Office Manager"));
  assert.ok(r.length <= 5);
  assert.equal(m.listMatches({ query: "warehouse", minScore: 0, limit: 1 }).length, 1);
});

test("scoreJob is defensive about resumes and targets with missing arrays", () => {
  const j = full(job("def", "Engineer"));
  const sloppyResume: any = { name: "J", experience: [{ company: "A", title: "Engineer" }, { company: "B", title: "Dev", bullets: null }] };
  assert.doesNotThrow(() => m.scoreJob(j, { firstName: "J", lastName: "D", email: "e", targets: { titles: "PM" as any, keywords: null as any } }, sloppyResume));
  assert.doesNotThrow(() => m.scoreJob(j, undefined, { name: "J" } as any));
});

test("location: off-target cities and foreign-only remote sink; title words must be in order", () => {
  const prof = { firstName: "A", lastName: "B", email: "a@b.c",
    targets: { titles: ["Product Engineer"], locations: ["New York", "Remote"], remoteOk: true } } as any;
  const mk = (id: string, title: string, location: string, remote: boolean) => ({
    id, ats: "greenhouse", boardSlug: "x", company: "X", title, location, remote, description: "",
    url: "u", applyUrl: "u", firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString(), open: true,
    descriptionComplete: true,
  }) as any;
  const s = (j: any) => m.scoreJob(j, prof, undefined).score;
  const nyc = s(mk("1", "Product Engineer", "New York, NY", false));
  const usRemote = s(mk("2", "Product Engineer", "Remote (US)", true));
  const ukRemote = s(mk("3", "Product Engineer", "UK - Remote", true));
  const berlin = s(mk("4", "Product Engineer", "Berlin, Germany", false));
  const security = s(mk("5", "Product Security Engineer", "New York, NY", false));
  assert.ok(nyc >= usRemote && usRemote > ukRemote + 30, `${nyc} ${usRemote} ${ukRemote}`);
  assert.ok(nyc > berlin + 30, `${nyc} ${berlin}`);
  assert.ok(nyc > security, `${nyc} ${security}`);
});

test("location: whole words and metro aliases", () => {
  const mk = (id: string, location: string) => full(job(id, "Product Engineer", { location }));
  const reasons = (targets: string[], location: string) =>
    m.scoreJob(mk(location, location), { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Product Engineer"], locations: targets } } as any, undefined).reasons;
  assert.ok(reasons(["New York"], "NYC").some(r => /Location matches/.test(r)));
  assert.ok(reasons(["New York"], "Brooklyn, NY").some(r => /Location matches/.test(r)));
  assert.ok(reasons(["San Francisco"], "SF Bay Area").some(r => /Location matches/.test(r)));
  assert.ok(reasons(["LA"], "Los Angeles, CA").some(r => /Location matches/.test(r)));
  const atl = reasons(["LA"], "Atlanta, GA");
  assert.ok(!atl.some(r => /Location matches/.test(r)) && atl.some(r => /outside your targets/.test(r)), atl.join("; "));
});

test("title overlap ignores level words; seniority comes from the target title when not set", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Senior Software Engineer"], locations: ["New York"] } } as any;
  const s = (title: string) => m.scoreJob(full(job(title, title)), p, undefined);
  const senior = s("Senior Software Engineer");
  const iii = s("Software Engineer III");
  assert.ok(iii.reasons.some(r => /Title matches/.test(r)), iii.reasons.join("; "));
  assert.ok(Math.abs(senior.score - iii.score) <= 5, `${senior.score} ${iii.score}`);
  assert.ok(s("Staff Software Engineer").reasons.some(r => /Title matches/.test(r)));
  const junior = s("Junior Software Engineer");
  assert.ok(junior.reasons.some(r => /Seniority mismatch/.test(r)), junior.reasons.join("; "));
  assert.ok(junior.score < senior.score);
});

test("levelOf takes the highest level in a title", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Director Engineering"], seniority: ["senior"] } } as any;
  const r = (title: string) => m.scoreJob(full(job(title, title)), p, undefined).reasons;
  for (const t of ["Senior Director, Engineering", "Senior Staff Engineer", "Senior VP Engineering"])
    assert.ok(r(t).some(x => /Seniority mismatch/.test(x)), t);
  assert.ok(r("Senior Product Manager").some(x => /Seniority fits/.test(x)));
  assert.ok(r("Associate Product Manager").some(x => /Seniority mismatch/.test(x)));
});

test("a target region expands to its countries: they count as target places", () => {
  const p = { firstName: "A", lastName: "B", email: "e",
    targets: { titles: ["Product Engineer"], regions: ["europe", "asean"], remoteOk: true } } as any;
  const mk = (id: string, location: string, remote = false) => full(job(id, "Product Engineer", { location, remote }));
  assert.equal(m.placeFit(mk("1", "Berlin, Germany"), p, undefined), "target");
  assert.equal(m.placeFit(mk("2", "Singapore"), p, undefined), "target", "ASEAN country");
  assert.equal(m.placeFit(mk("3", "Austin, TX"), p, undefined), "outside", "a country outside the chosen regions");
  assert.equal(m.placeFit(mk("4", "Remote (EMEA)", true), p, undefined), "target", "the preset carries the region word too");
  const berlin = m.scoreJob(mk("5", "Berlin, Germany"), p, undefined);
  const austin = m.scoreJob(mk("6", "Austin, TX"), p, undefined);
  assert.ok(berlin.reasons.some(r => /Location matches/.test(r)), berlin.reasons.join("; "));
  assert.ok(berlin.score > austin.score + 30, `${berlin.score} vs ${austin.score}`);
});

test("excludeCompanies matches whole names, not substrings", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Engineer"], excludeCompanies: ["Meta"] } } as any;
  const s = (company: string) => m.scoreJob(full(job(company, "Engineer", { company })), p, undefined);
  assert.equal(s("Meta").score, 0);
  assert.equal(s("Meta Platforms Inc").score, 0);
  const mb = s("Metabase");
  assert.ok(mb.score > 0 && !mb.reasons.some(r => /Excluded/.test(r)), mb.reasons.join("; "));
});

test("experience: a posting asking for far more years than the resume shows is marked down", () => {
  const y = new Date().getFullYear();
  const resume = { name: "A", experience: [{ company: "Globex", title: "Solutions Engineer", start: String(y - 3), end: "Present", bullets: [] }],
    education: [], skills: [] } as any;
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Solutions Engineer"], locations: ["New York"] } } as any;
  const s = (id: string, description: string) => m.scoreJob(full(job(id, "Solutions Engineer", { description })), p, resume);
  const base = s("x0", "We build things.");
  const eight = s("x1", "We build things. You have 8+ years as a Solutions Engineer.");
  assert.equal(base.score - eight.score, 15, `${base.score} ${eight.score}`);
  assert.ok(eight.reasons.includes("Asks for 8+ years, your resume shows about 3"), eight.reasons.join("; "));
  for (const d of ["We build things. 1-4 years of software engineering experience.", "We build things. For 10 years we have served banks.",
    "We build things. At least 4 years of experience."]) {
    const r = s(d, d);
    assert.equal(r.score, base.score, d);
    assert.ok(!r.reasons.some(x => /Asks for/.test(x)), d);
  }
  assert.ok(s("x2", "We build things. A minimum of 10 years in sales engineering.").reasons.some(x => /Asks for 10\+ years/.test(x)));
  assert.equal(m.scoreJob(full(job("x3", "Solutions Engineer", { description: "8+ years required." })), p, undefined).reasons.some(x => /Asks for/.test(x)), false);
});

test("keywords: a resume skill that is an ordinary word counts only when the posting names it; profile keywords match as before", () => {
  const p = { firstName: "J", lastName: "D", email: "e", targets: { titles: ["Account Executive"], keywords: ["customer"] } };
  const resume = { name: "J D", skills: ["Reflect", "Stripe", "TypeScript"], experience: [] } as any;
  const why = (description: string) => m.scoreJob(full(job("kw", "Account Executive", { description })), p as any, resume).reasons.join(" | ");
  const verb = why("Our pay should reflect your impact. Help each customer grow. Reflect on what worked.");
  assert.match(verb, /Mentions customer/);
  assert.doesNotMatch(verb, /reflect/i, verb);
  assert.match(why("You will take notes in Reflect, Notion and Stripe dashboards for each customer."), /Mentions customer, Reflect, Stripe/);
  assert.match(why("Experience with typescript and a customer focus."), /Mentions customer, TypeScript/, "a skill that is not an ordinary word still matches in lowercase");
  const kw = { ...p, targets: { ...p.targets, keywords: ["reflect"] } };
  assert.match(m.scoreJob(full(job("kw2", "Account Executive", { description: "Our pay should reflect your impact." })), kw as any, resume).reasons.join(" "),
    /Mentions reflect/, "a profile keyword keeps matching the plain word");
});

test("entry-level sales seats do not count as a target title match; non-openings stay out of matches", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Business Development", "Partnerships"], locations: ["New York"] } } as any;
  const r = (title: string, prof = p) => m.scoreJob(full(job(title, title)), prof, undefined);
  for (const t of ["Business Development Representative (BDR)", "Business Development Representative, Strategic (New York City)",
    "Sales Development Rep", "Founding BDR", "SDR, Partnerships"]) {
    const x = r(t);
    assert.ok(!x.reasons.some(y => /Title (matches|partly)/.test(y)) && x.reasons.includes("Title does not match your targets"), `${t}: ${x.reasons.join("; ")}`);
  }
  assert.ok(r("Head of Business Development").reasons.some(y => /Title matches/.test(y)));
  const bdr = { ...p, targets: { ...p.targets, titles: ["Business Development Representative"] } };
  assert.ok(r("Business Development Representative (BDR)", bdr).reasons.some(y => /Title matches/.test(y)), "a target that names the seat still matches");

  db.upsertJobs([job("fo1", "Future Opportunity: Partnerships Lead"), job("fo2", "Partnerships Lead - Talent Pool"),
    job("fo3", "General Application", { description: "Partnerships and business development roles." }), job("fo4", "Evergreen - Partnerships Manager"), job("fo5", "Partnerships Lead")]);
  profile.saveProfile(p);
  const titles = m.listMatches({ limit: 50, minScore: 0 }).map(x => x.job.title);
  assert.ok(titles.includes("Partnerships Lead"), titles.join(" | "));
  for (const t of ["Future Opportunity: Partnerships Lead", "Partnerships Lead - Talent Pool", "General Application", "Evergreen - Partnerships Manager"])
    assert.ok(!titles.includes(t), t);
});

test("remote region: a remote role limited to a region the user is not in gets no region credit", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Forward Deployed Engineer"], locations: ["New York", "Remote"], remoteOk: true } } as any;
  const r = (location: string) => m.scoreJob(full(job(location, "Forward Deployed Engineer", { location, remote: true })), p, undefined).reasons;
  for (const loc of ["Anywhere in Latin America", "Remote - LATAM", "Remote, EMEA", "Remote (Europe)", "Remote - India", "Remote, APAC", "UK Remote", "Canada only", "Remote - South America", "Oceania", "Remote - ANZ"]) {
    const x = r(loc);
    assert.ok(!x.includes("Remote in a region you can work from") && x.some(y => /Remote only in/.test(y)), `${loc}: ${x.join("; ")}`);
  }
  for (const loc of ["Canada, USA", "Remote - Americas", "Anywhere", "Remote (US)", "North America"])
    assert.ok(r(loc).includes("Remote in a region you can work from"), loc);
});

test("remote flag on a one-city posting that never says remote earns no remote points", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Forward Deployed Engineer"], locations: ["New York", "Remote"], remoteOk: true } } as any;
  const s = (id: string, o: any) => m.scoreJob(full(job(id, "Forward Deployed Engineer (FDE) - AI Infra - SF", { remote: true, ...o })), p, undefined);
  const sf = s("sf1", { location: "San Francisco", description: "Forward Deployed Engineers lead complex deployments of frontier models." });
  assert.ok(!sf.reasons.some(r => /^Remote/.test(r)), sf.reasons.join("; "));
  assert.ok(sf.reasons.some(r => /names only San Francisco/.test(r)), sf.reasons.join("; "));
  const said = s("sf2", { location: "San Francisco", description: "This role is remote friendly." });
  assert.ok(said.reasons.includes("Remote (region not stated)"), said.reasons.join("; "));
  assert.equal(sf.score, said.score - 9);
  const many = s("sf3", { location: "San Francisco; Austin", description: "Deployments." });
  assert.ok(many.reasons.includes("Remote (region not stated)"), many.reasons.join("; "));
});

test("age: postings older than 60 and 120 days lose 5 and 10 points and say how old they are; closed roles stay out", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Forward Deployed Engineer"], locations: ["New York"] } } as any;
  const ago = (d: number) => new Date(Date.now() - d * 86400e3).toISOString();
  const s = (d: number) => m.scoreJob(full(job(`age${d}`, "Forward Deployed Engineer", { postedAt: ago(d) })), p, undefined);
  const d45 = s(45), d70 = s(70), d130 = s(130);
  assert.equal(d45.score - d70.score, 2 + 5, `${d45.score} ${d70.score}`);   // 2 recency points, then the 5-point penalty
  assert.equal(d45.score - d130.score, 2 + 10, `${d45.score} ${d130.score}`);
  assert.ok(d70.reasons.includes("Posted 2 months ago"), d70.reasons.join("; "));
  assert.ok(d130.reasons.includes("Posted 4 months ago"), d130.reasons.join("; "));
  assert.ok(!d45.reasons.some(r => /months ago/.test(r)));

  db.upsertJobs([job("gone1", "Forward Deployed Engineer, Gone")]);
  db.closeJob("greenhouse:x:gone1");
  profile.saveProfile(p);
  assert.ok(!m.listMatches({ limit: 50, minScore: 0 }).some(x => x.job.id === "greenhouse:x:gone1"));
});

test("reasons show skills in their usual casing", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Product Engineer"], keywords: ["ai", "llm", "typescript", "next.js", "customer"] } } as any;
  const resume = { name: "A", skills: ["Codex", "Python", "Docker (containers)"], experience: [] } as any;
  const r = m.scoreJob(full(job("case", "Product Engineer", { description: "AI and LLM work in TypeScript and Next.js for each customer, with Codex, Python and Docker." })), p, resume);
  assert.ok(r.reasons.includes("Mentions AI, LLM, TypeScript, Next.js, customer, Codex and 2 more"), r.reasons.join("; "));
});

test("a different engineering discipline before or inside the target title is not a title match", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Design Engineer"], locations: ["New York"] } } as any;
  const r = (title: string, prof = p) => m.scoreJob(full(job(title, title)), prof, undefined).reasons;
  for (const t of ["Senior Mechanical Design Engineer - Cooling Loops", "Electrical Design Engineer", "Hardware Design Engineer II",
    "RF Design Engineer", "Design Thermal Engineer", "Staff PCB Design Engineer", "Process Design Engineer"]) {
    const x = r(t);
    assert.ok(!x.some(y => /Title (matches|partly)/.test(y)), `${t}: ${x.join("; ")}`);
  }
  assert.ok(r("Senior Design Engineer").some(y => /Title matches/.test(y)));
  assert.ok(r("Design Engineer, Manufacturing Tools").some(y => /Title matches/.test(y)), "a discipline word after the title does not block");
  const mech = { ...p, targets: { ...p.targets, titles: ["Mechanical Design Engineer"] } };
  assert.ok(r("Senior Mechanical Design Engineer - Cooling Loops", mech).some(y => /Title matches/.test(y)), "a target naming the discipline still matches");
});

test("keywords: ordinary words that are not skills (customer, team, product, sales ...) count only when the profile keywords list them", () => {
  const p = { firstName: "J", lastName: "D", email: "e", targets: { titles: ["Account Executive"], keywords: [] as string[] } };
  const resume = { name: "J D", skills: ["Customer", "Teams", "product", "Growth", "Sales", "Data", "TypeScript"],
    experience: [{ company: "A", title: "AE", bullets: ["Grew customer accounts with the sales team", "Customer data strategy for operations"] }] } as any;
  const text = "Help each Customer grow. Our sales team builds product with data, strategy and operations. We use TypeScript.";
  const s = (prof: any) => m.scoreJob(full(job("ow", "Account Executive", { description: text })), prof, resume);
  const plain = s(p);
  assert.match(plain.reasons.join(" | "), /Mentions TypeScript(?! ?,)/, plain.reasons.join(" | "));
  assert.doesNotMatch(plain.reasons.join(" | "), /customer|sales|team|product|growth|data/i);
  const none = m.scoreJob(full(job("ow2", "Account Executive", { description: "Help each customer grow. Our sales team owns product data, strategy and operations." })), p as any, resume);
  assert.ok(!none.reasons.some(r => /Mentions|Shares/.test(r)), none.reasons.join(" | "));
  const listed = s({ ...p, targets: { ...p.targets, keywords: ["customer"] } });
  assert.match(listed.reasons.join(" | "), /Mentions customer/, "a profile keyword still counts");
  assert.ok(listed.score > plain.score);
});

test("SMB and level-numbered sales seats (Executive II) do not count as a target title match unless the target says so", () => {
  const p = { firstName: "A", lastName: "B", email: "e", targets: { titles: ["Business Development", "Account Executive", "Software Engineer"], locations: ["New York"] } } as any;
  const r = (title: string, prof = p) => m.scoreJob(full(job(title, title)), prof, undefined).reasons;
  for (const t of ["SMB Business Development Executive II, Retention", "SMB Business Development Executive II - New Bets",
    "Business Development Executive I", "Business Development Executive 2 (Remote)", "SMB Account Executive", "Account Executive II, Mid-Market"]) {
    const x = r(t);
    assert.ok(!x.some(y => /Title (matches|partly)/.test(y)), `${t}: ${x.join("; ")}`);
  }
  for (const t of ["Business Development Executive", "Senior Account Executive, Enterprise", "Software Engineer II", "Business Development Lead, EMEA"])
    assert.ok(r(t).some(y => /Title matches/.test(y)), t);
  const smb = { ...p, targets: { ...p.targets, titles: ["SMB Account Executive", "Account Executive II"] } };
  assert.ok(r("SMB Account Executive", smb).some(y => /Title matches/.test(y)), "a target naming SMB still matches");
  assert.ok(r("Account Executive II, Mid-Market", smb).some(y => /Title matches/.test(y)), "a target naming the level still matches");
});
