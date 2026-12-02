// Seed question bank: the original 34 (mirrored in frontend/src/mocks/questions.ts) + the sourced bank in ./bank/
// (incl. extra-*.ts: 30 DTM-format questions per subject).
// Source of truth is the DB; `pnpm db:seed` upserts these. `pnpm check:questions` validates them.
import type { Question, QuestionSource, Subject } from "../contract/domain.js";
import { MATH_BANK } from "./bank/math.js";
import { PHYSICS_BANK } from "./bank/physics.js";
import { UZLANG_BANK } from "./bank/uzlang.js";
import { HISTORY_BANK } from "./bank/history.js";
import { ENGLISH_BANK } from "./bank/english.js";
import { GEOGRAPHY_BANK } from "./bank/geography.js";
import { CHEMISTRY_BANK } from "./bank/chemistry.js";
import { BIOLOGY_BANK } from "./bank/biology.js";
import { SAT_BANK } from "./bank/sat.js";
import { MILLIY_HISTORY, MILLIY_MATH } from "./bank/milliy.js";
import { BIOLOGY_DTM, CHEMISTRY_DTM, MATH_DTM, PHYSICS_DTM } from "./bank/extra-stem.js";
import { GEOGRAPHY_DTM, HISTORY_DTM } from "./bank/extra-hum.js";
import { ENGLISH_DTM, SAT_DTM, UZLANG_DTM } from "./bank/extra-lang.js";

export const SUBJECTS: Subject[] = [
  { id: "math", name: "Matematika", track: "DTM" },
  { id: "physics", name: "Fizika", track: "DTM" },
  { id: "uzlang", name: "Ona tili", track: "DTM" },
  { id: "history", name: "Tarix", track: "DTM" },
  { id: "english", name: "Ingliz tili", track: "Milliy sertifikat" },
  { id: "geography", name: "Geografiya", track: "Milliy sertifikat" },
  { id: "chemistry", name: "Kimyo", track: "Milliy sertifikat" },
  { id: "biology", name: "Biologiya", track: "Milliy sertifikat" },
  { id: "sat", name: "SAT", track: "SAT" },
];

const q = (
  id: string,
  topic: string,
  stem: string,
  options: string[],
  correct: number,
  explanation: string,
  difficultyRating = 1200,
  difficultyLabel: Question["difficultyLabel"] = "medium",
  distractorNotes?: Record<string, string>,
): Question => ({
  id,
  type: "mcq",
  stem,
  topic,
  difficultyLabel,
  difficultyRating,
  avgTimeSec: 35,
  ...shuffled(id, options, correct, distractorNotes),
  explanation,
});

/** Deterministically rotates options per question so the answer isn't always "A". */
function shuffled(id: string, options: string[], correct: number, notes?: Record<string, string>) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const shift = h % options.length;
  const order = options.map((_, i) => (i + shift) % options.length);
  const letter = (i: number) => String.fromCharCode(97 + i);
  const newIndexOf = (orig: number) => order.indexOf(orig);
  return {
    options: order.map((orig, i) => ({ id: letter(i), text: options[orig] })),
    correctAnswer: [letter(newIndexOf(correct))],
    distractorNotes: notes
      ? Object.fromEntries(Object.entries(notes).map(([k, v]) => [letter(newIndexOf(k.charCodeAt(0) - 97)), v]))
      : undefined,
  };
}

export const MATH_QUESTIONS: Question[] = [
  q("m1", "Kvadrat tenglamalar", "$x^2 - 5x + 6 = 0$ tenglama ildizlari yig‘indisini toping.", ["$-5$", "$5$", "$6$", "$-6$"], 1,
    "Viyet teoremasiga ko‘ra $x_1 + x_2 = -\\frac{b}{a} = 5$.", 1050, "easy",
    { a: "Ishorani almashtirib yubordingiz: yig‘indi $-b/a$, ya’ni $-(-5) = 5$.", c: "Bu ildizlar ko‘paytmasi ($c/a$), yig‘indisi emas." }),
  q("m2", "Foizlar", "Narx avval $20\\%$ ga oshirildi, keyin $20\\%$ ga tushirildi. Yakuniy narx dastlabkisiga nisbatan qanday o‘zgardi?", ["O‘zgarmadi", "$4\\%$ ga kamaydi", "$4\\%$ ga oshdi", "$2\\%$ ga kamaydi"], 1,
    "$1{,}2 \\cdot 0{,}8 = 0{,}96$, demak narx $4\\%$ ga kamaydi.", 1180, "medium",
    { a: "Foizlar har xil asosdan olinadi: ikkinchi $20\\%$ oshgan narxdan hisoblanadi." }),
  q("m3", "Logarifmlar", "$\\log_2 32 - \\log_3 9$ ni hisoblang.", ["$3$", "$2$", "$7$", "$4$"], 0,
    "$\\log_2 32 = 5$, $\\log_3 9 = 2$, demak $5 - 2 = 3$.", 1150, "easy"),
  q("m4", "Progressiyalar", "Arifmetik progressiyada $a_1 = 3$, $d = 4$. $a_{10}$ ni toping.", ["$39$", "$43$", "$40$", "$36$"], 0,
    "$a_n = a_1 + (n-1)d = 3 + 9 \\cdot 4 = 39$.", 1120, "easy",
    { b: "$(n-1)$ o‘rniga $n$ olingan: $3 + 10 \\cdot 4 = 43$." }),
  q("m5", "Trigonometriya", "$\\sin^2 37^\\circ + \\cos^2 37^\\circ + \\tan 45^\\circ$ qiymatini toping.", ["$1$", "$2$", "$0$", "$\\sqrt{2}$"], 1,
    "Asosiy ayniyat: $\\sin^2\\alpha + \\cos^2\\alpha = 1$, $\\tan 45^\\circ = 1$. Jami $2$.", 1220, "medium"),
  q("m6", "Tengsizliklar", "$|x - 3| < 2$ tengsizlikning butun yechimlari nechta?", ["$3$", "$4$", "$5$", "$2$"], 0,
    "$1 < x < 5$, butun yechimlar: $2, 3, 4$ — jami $3$ ta.", 1300, "medium",
    { c: "Chegaralar ($1$ va $5$) qat’iy tengsizlikka kirmaydi." }),
  q("m7", "Funksiyalar", "$f(x) = 2x + 1$ bo‘lsa, $f(f(2))$ ni toping.", ["$11$", "$5$", "$9$", "$10$"], 0,
    "$f(2) = 5$, $f(5) = 11$.", 1240, "medium"),
  q("m8", "Geometriya", "To‘g‘ri burchakli uchburchak katetlari $6$ va $8$. Gipotenuzaga tushirilgan balandlikni toping.", ["$4{,}8$", "$5$", "$4$", "$7$"], 0,
    "Gipotenuza $10$, $h = \\frac{6 \\cdot 8}{10} = 4{,}8$.", 1380, "hard"),
  q("m9", "Kombinatorika", "$5$ ta kitobni javonga necha xil usulda terish mumkin?", ["$120$", "$25$", "$60$", "$720$"], 0,
    "$5! = 120$.", 1160, "easy"),
  q("m10", "Darajalar", "$\\dfrac{2^{10} \\cdot 4^{3}}{8^{5}}$ ni soddalashtiring.", ["$2$", "$1$", "$4$", "$\\frac{1}{2}$"], 0,
    "$2^{10} \\cdot 2^{6} / 2^{15} = 2^{1} = 2$.", 1320, "hard"),
];


export const PHYSICS_QUESTIONS: Question[] = [
  q("p1", "Kinematika", "Jism $v_0 = 0$ dan $a = 2\\ \\text{m/s}^2$ tezlanish bilan harakatlanmoqda. $5$ s da qancha yo‘l bosadi?", ["$25$ m", "$10$ m", "$50$ m", "$12{,}5$ m"], 0,
    "$s = \\frac{at^2}{2} = \\frac{2 \\cdot 25}{2} = 25$ m.", 1150, "easy", { b: "Bu tezlik $v = at$ ga o‘xshab hisoblangan; yo‘l formulasi $at^2/2$." }),
  q("p2", "Dinamika", "Massasi $4$ kg jismga $12$ N kuch ta’sir qilmoqda. Tezlanishni toping.", ["$3\\ \\text{m/s}^2$", "$48\\ \\text{m/s}^2$", "$0{,}33\\ \\text{m/s}^2$", "$8\\ \\text{m/s}^2$"], 0,
    "Nyutonning II qonuni: $a = F/m = 12/4 = 3$.", 1080, "easy"),
  q("p3", "Energiya", "$2$ kg jism $10$ m balandlikda. Potensial energiyasi qancha? ($g = 10$)", ["$200$ J", "$20$ J", "$100$ J", "$2000$ J"], 0,
    "$E_p = mgh = 2 \\cdot 10 \\cdot 10 = 200$ J.", 1120, "easy"),
  q("p4", "O‘zgarmas tok", "Qarshiligi $6\\ \\Omega$ bo‘lgan o‘tkazgichdan $2$ A tok o‘tmoqda. Kuchlanish?", ["$12$ V", "$3$ V", "$8$ V", "$4$ V"], 0,
    "Om qonuni: $U = IR = 2 \\cdot 6 = 12$ V.", 1100, "easy"),
  q("p5", "Dinamika", "Ishqalanish koeffitsienti $0{,}2$, massa $5$ kg. Gorizontal sirtda ishqalanish kuchi? ($g=10$)", ["$10$ N", "$1$ N", "$25$ N", "$50$ N"], 0,
    "$F = \\mu m g = 0{,}2 \\cdot 5 \\cdot 10 = 10$ N.", 1260, "medium"),
  q("p6", "Kinematika", "Avtomobil $72$ km/soat tezlikda. Bu necha m/s?", ["$20$", "$7{,}2$", "$72$", "$36$"], 0,
    "$72 \\cdot \\frac{1000}{3600} = 20$ m/s.", 1040, "easy"),
  q("p7", "Linzalar", "Fokus masofasi $0{,}5$ m bo‘lgan linzaning optik kuchi?", ["$2$ dptr", "$0{,}5$ dptr", "$5$ dptr", "$1$ dptr"], 0,
    "$D = 1/F = 1/0{,}5 = 2$ dptr.", 1300, "medium"),
  q("p8", "Energiya", "$3$ m/s tezlikdagi $4$ kg jismning kinetik energiyasi?", ["$18$ J", "$12$ J", "$36$ J", "$6$ J"], 0,
    "$E_k = \\frac{mv^2}{2} = \\frac{4 \\cdot 9}{2} = 18$ J.", 1180, "medium", { c: "$mv^2$ ni 2 ga bo‘lish unutilgan." }),
];

export const UZLANG_QUESTIONS: Question[] = [
  q("u1", "Imlo qoidalari", "Qaysi so‘z to‘g‘ri yozilgan?", ["Mo‘jiza", "Mo‘jjiza", "Mujiza", "Mo‘’jiza"], 0, "To‘g‘ri yozilishi: **mo‘jiza**.", 1150, "easy"),
  q("u2", "Tinish belgilari", "Qaysi gapda vergul to‘g‘ri qo‘yilgan?", ["Bahor keldi, daraxtlar gulladi.", "Bahor, keldi daraxtlar gulladi.", "Bahor keldi daraxtlar, gulladi.", "Bahor keldi daraxtlar gulladi,"], 0,
    "Qo‘shma gap qismlari orasida vergul qo‘yiladi.", 1120, "easy"),
  q("u3", "Ot", "Qaysi so‘z turdosh ot?", ["kitob", "Toshkent", "Amudaryo", "Navoiy"], 0, "Turdosh ot bir xil narsalarning umumiy nomi: *kitob*.", 1060, "easy"),
  q("u4", "Fe’l", "«O‘qiyotgan» so‘zi qaysi shaklda?", ["Sifatdosh", "Ravishdosh", "Harakat nomi", "Bo‘lishsiz fe’l"], 0,
    "-yotgan qo‘shimchasi sifatdosh yasaydi.", 1340, "hard", { b: "Ravishdosh -ib, -a, -guncha kabi qo‘shimchalar bilan yasaladi." }),
  q("u5", "Gap bo‘laklari", "«Men kitob o‘qidim» gapida «kitob» qaysi bo‘lak?", ["To‘ldiruvchi", "Ega", "Kesim", "Hol"], 0,
    "Nimani? so‘rog‘iga javob beradi — vositasiz to‘ldiruvchi.", 1220, "medium"),
  q("u6", "Imlo qoidalari", "Qaysi qatorda qo‘shma so‘z qo‘shib yozilgan?", ["Toshbaqa", "Tosh baqa", "Tosh-baqa", "Toshbaqa-"], 0, "*Toshbaqa* qo‘shib yoziladi.", 1180, "medium"),
  q("u7", "Fe’l", "Qaysi so‘z fe’l?", ["yugurmoq", "tez", "chiroyli", "uy"], 0, "Harakatni bildiradi: *yugurmoq*.", 1020, "easy"),
  q("u8", "Tinish belgilari", "Ko‘chirma gapdan keyin muallif gapi kelsa, ko‘chirma gapdan so‘ng nima qo‘yiladi?", ["Vergul va tire", "Nuqta", "Ikki nuqta", "Qavs"], 0,
    "«Ko‘chirma gap», — dedi muallif.", 1290, "medium"),
];

export const HISTORY_QUESTIONS: Question[] = [
  q("h1", "Temuriylar", "Amir Temur davlati poytaxti qaysi shahar bo‘lgan?", ["Samarqand", "Buxoro", "Xiva", "Termiz"], 0, "Amir Temur 1370-yildan Samarqandni poytaxt qildi.", 1080, "easy"),
  q("h2", "Mustaqillik", "O‘zbekiston mustaqilligi qachon e’lon qilingan?", ["1991-yil 31-avgust", "1991-yil 1-sentabr", "1992-yil 8-dekabr", "1990-yil 20-iyun"], 0,
    "31-avgust Oliy Kengash qarori; 1-sentabr — Mustaqillik kuni bayrami.", 1150, "easy", { b: "1-sentabr — bayram kuni, e’lon esa 31-avgustda." }),
  q("h3", "Temuriylar", "Mirzo Ulug‘bek rasadxonasi qaysi shaharda qurilgan?", ["Samarqand", "Hirot", "Buxoro", "Shahrisabz"], 0, "XV asr, Samarqand.", 1110, "easy"),
  q("h4", "Buyuk ipak yo‘li", "Buyuk ipak yo‘li qaysi ikki mintaqani bog‘lagan?", ["Xitoy va O‘rta yer dengizi", "Hindiston va Afrika", "Rossiya va Eron", "Arabiston va Hindiston"], 0,
    "Xitoydan O‘rta yer dengizigacha.", 1060, "easy"),
  q("h5", "Xonliklar", "Qo‘qon xonligining asoschisi kim?", ["Shohruhbiy", "Muhammad Rahimxon", "Ubaydullaxon", "Olimxon"], 0, "XVIII asr boshi, Shohruhbiy.", 1360, "hard"),
  q("h6", "Ilk davlatlar", "«Avesto» qaysi dinning muqaddas kitobi?", ["Zardushtiylik", "Buddizm", "Islom", "Moniylik"], 0, "Zardushtiylik.", 1200, "medium"),
  q("h7", "Temuriylar", "«Boburnoma» muallifi kim?", ["Zahiriddin Muhammad Bobur", "Alisher Navoiy", "Mirzo Ulug‘bek", "Husayn Boyqaro"], 0, "Bobur.", 1040, "easy"),
  q("h8", "Xonliklar", "Xiva xonligi qaysi hududda joylashgan edi?", ["Xorazm", "Farg‘ona", "Zarafshon", "Surxon"], 0, "Xorazm vohasi.", 1130, "easy"),
];

/** Original 34 questions: written by the Ilm-Mate team (verified, licence Ilm-Mate). */
const ILM_MATE: QuestionSource = { origin: "verified", license: "Ilm-Mate", sourceName: "Ilm-Mate jamoasi" };
const withSource = (list: Question[]) => list.map((x) => ({ ...x, source: x.source ?? ILM_MATE }));

export const QUESTIONS_BY_SUBJECT: Record<string, Question[]> = {
  math: [...withSource(MATH_QUESTIONS), ...MATH_BANK, ...MILLIY_MATH, ...MATH_DTM],
  physics: [...withSource(PHYSICS_QUESTIONS), ...PHYSICS_BANK, ...PHYSICS_DTM],
  uzlang: [...withSource(UZLANG_QUESTIONS), ...UZLANG_BANK, ...UZLANG_DTM],
  history: [...withSource(HISTORY_QUESTIONS), ...HISTORY_BANK, ...MILLIY_HISTORY, ...HISTORY_DTM],
  english: [...ENGLISH_BANK, ...ENGLISH_DTM],
  geography: [...GEOGRAPHY_BANK, ...GEOGRAPHY_DTM],
  chemistry: [...CHEMISTRY_BANK, ...CHEMISTRY_DTM],
  biology: [...BIOLOGY_BANK, ...BIOLOGY_DTM],
  sat: [...SAT_BANK, ...SAT_DTM],
};

export const ALL_QUESTIONS: Question[] = Object.values(QUESTIONS_BY_SUBJECT).flat();
export const questionById = (id: string) => ALL_QUESTIONS.find((x) => x.id === id);
