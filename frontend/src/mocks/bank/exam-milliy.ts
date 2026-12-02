// Milliy sertifikat (matematika) format tasks that only the mock exam uses — not seeded, never in duels:
// 33–35 "moslashtirish" (type "match") and 36–45 open short-answer tasks split into a) and b) (type "numeric").
// Original tasks written by Ilm-Mate in the published format; no exam items are copied.
import type { Question } from "@/lib/types/domain";
import { SRC } from "./helpers";

const letter = (i: number) => String.fromCharCode(97 + i);

/** Matching task: `pairs[i]` = index into `right` that matches `left[i]`; extra right items are distractors. */
function match(id: string, topic: string, stem: string, left: string[], right: string[], pairs: number[], explanation: string, rating = 1250): Question {
  return {
    id,
    type: "match",
    stem,
    topic,
    matchLeft: left,
    options: right.map((text, i) => ({ id: letter(i), text })),
    correctAnswer: pairs.map(letter),
    explanation,
    difficultyLabel: rating < 1100 ? "easy" : rating < 1330 ? "medium" : "hard",
    difficultyRating: rating,
    avgTimeSec: 90,
    source: SRC.milliy,
  };
}

/** Open task with parts a) and b): two numeric questions sharing the condition. Answers may be fractions ("1/6"). */
function open(n: number, topic: string, condition: string, a: [string, string], b: [string, string], explanation: string, rating = 1250): Question[] {
  const part = (key: "a" | "b", [ask, answer]: [string, string]): Question => ({
    id: `mso${n}${key}`,
    type: "numeric",
    stem: `${condition}\n\n**${key})** ${ask}`,
    topic,
    options: [],
    correctAnswer: [answer],
    tolerance: 1e-6,
    explanation,
    difficultyLabel: rating < 1100 ? "easy" : rating < 1330 ? "medium" : "hard",
    difficultyRating: rating,
    avgTimeSec: 120,
    source: SRC.milliy,
  });
  return [part("a", a), part("b", b)];
}

export const MILLIY_MATCH: Question[] = [
  match("msx1", "Moslashtirish · Hosila", "Funksiyani uning hosilasi bilan moslashtiring.", ["$x^2$", "$\\sin x$", "$\\ln x$"], ["$2x$", "$\\cos x$", "$\\frac{1}{x}$", "$-\\cos x$", "$x$"], [0, 1, 2],
    "$(x^2)' = 2x$, $(\\sin x)' = \\cos x$, $(\\ln x)' = \\frac{1}{x}$."),
  match("msx2", "Moslashtirish · Planimetriya", "Shaklni uning yuzi formulasi bilan moslashtiring.", ["Doira", "Uchburchak", "Trapetsiya"], ["$\\pi r^2$", "$\\frac{1}{2} a h$", "$\\frac{a + b}{2} h$", "$a^2$", "$2\\pi r$"], [0, 1, 2],
    "Doira — $\\pi r^2$; uchburchak — $\\frac{1}{2}ah$; trapetsiya — asoslar yig‘indisining yarmi balandlikka ko‘paytmasi. $2\\pi r$ — aylana uzunligi.", 1100),
  match("msx3", "Moslashtirish · Algebra", "Ifodani uning qiymati bilan moslashtiring.", ["$\\log_2 8$", "$\\sqrt{49}$", "$2^{-1}$"], ["$3$", "$7$", "$\\frac{1}{2}$", "$4$", "$-2$"], [0, 1, 2],
    "$\\log_2 8 = 3$, $\\sqrt{49} = 7$, $2^{-1} = \\frac{1}{2}$.", 1100),
  match("msx4", "Moslashtirish · Tenglamalar", "Tenglamani uning ildizi bilan moslashtiring.", ["$2x + 3 = 11$", "$\\frac{x}{3} = 2$", "$5x - 5 = 0$"], ["$4$", "$6$", "$1$", "$3$", "$8$"], [0, 1, 2],
    "$2x = 8 \\Rightarrow 4$; $x = 6$; $5x = 5 \\Rightarrow 1$.", 1050),
  match("msx5", "Moslashtirish · Trigonometriya", "Ifodani uning qiymati bilan moslashtiring.", ["$\\sin 90^\\circ$", "$\\cos 60^\\circ$", "$\\operatorname{tg} 0^\\circ$"], ["$1$", "$\\frac{1}{2}$", "$0$", "$\\frac{\\sqrt{3}}{2}$", "$-1$"], [0, 1, 2],
    "$\\sin 90^\\circ = 1$, $\\cos 60^\\circ = \\frac{1}{2}$, $\\operatorname{tg} 0^\\circ = 0$.", 1150),
  match("msx6", "Moslashtirish · Stereometriya", "Jismni uning hajmi formulasi bilan moslashtiring.", ["Kub", "Shar", "Konus"], ["$a^3$", "$\\frac{4}{3}\\pi r^3$", "$\\frac{1}{3}\\pi r^2 h$", "$\\pi r^2 h$", "$4\\pi r^2$"], [0, 1, 2],
    "Kub — $a^3$; shar — $\\frac{4}{3}\\pi r^3$; konus — $\\frac{1}{3}\\pi r^2 h$. $\\pi r^2 h$ — silindr hajmi, $4\\pi r^2$ — shar sirti.", 1250),
];

export const MILLIY_OPEN: Question[] = [
  ...open(1, "Ochiq topshiriq · Funksiya", "$f(x) = x^2 - 4x + 3$ funksiya berilgan.", ["$f(5)$ ni toping.", "8"], ["Tenglama $f(x) = 0$ ildizlari yig‘indisini toping.", "4"],
    "a) $25 - 20 + 3 = 8$. b) Viyet teoremasi: $x_1 + x_2 = 4$.", 1100),
  ...open(2, "Ochiq topshiriq · Progressiyalar", "Arifmetik progressiyada $a_1 = 3$, $d = 4$.", ["$a_{10}$ ni toping.", "39"], ["Dastlabki 10 ta hadi yig‘indisini toping.", "210"],
    "a) $a_{10} = 3 + 9 \\cdot 4 = 39$. b) $S_{10} = \\frac{3 + 39}{2} \\cdot 10 = 210$.", 1150),
  ...open(3, "Ochiq topshiriq · Logarifmlar", "Logarifmlarni hisoblang.", ["$\\log_3 81$", "4"], ["$\\log_2 0{,}125$", "-3"],
    "a) $3^4 = 81$. b) $0{,}125 = 2^{-3}$.", 1200),
  ...open(4, "Ochiq topshiriq · Ko‘rsatkichli tenglama", "Tenglamalarni yeching.", ["$3^{x + 1} = 27$", "2"], ["$2^{2x} = 64$", "3"],
    "a) $x + 1 = 3$. b) $2x = 6$.", 1150),
  ...open(5, "Ochiq topshiriq · Tenglamalar sistemasi", "$x + y = 7$ va $xy = 12$.", ["$x^2 + y^2$ ni toping.", "25"], ["$|x - y|$ ni toping.", "1"],
    "a) $(x + y)^2 - 2xy = 49 - 24 = 25$. b) $(x - y)^2 = 25 - 24 = 1$.", 1300),
  ...open(6, "Ochiq topshiriq · Planimetriya", "Uchburchakning tomonlari $6$, $8$ va $10$ ga teng.", ["Uchburchak yuzini toping.", "24"], ["Unga tashqi chizilgan aylana radiusini toping.", "5"],
    "$6^2 + 8^2 = 10^2$ — to‘g‘ri burchakli. a) $\\frac{6 \\cdot 8}{2} = 24$. b) $R$ — gipotenuzaning yarmi: $5$.", 1250),
  ...open(7, "Ochiq topshiriq · Aylana", "Aylana uzunligi $10\\pi$ ga teng.", ["Aylana radiusini toping.", "5"], ["Doira yuzi $S = k\\pi$ bo‘lsa, $k$ ni toping.", "25"],
    "a) $2\\pi r = 10\\pi \\Rightarrow r = 5$. b) $S = 25\\pi$.", 1050),
  ...open(8, "Ochiq topshiriq · Hosila", "$f(x) = x^3 - 6x^2 + 9x$ funksiya berilgan.", ["$f'(0)$ ni toping.", "9"], ["Funksiya kamayadigan oraliq uzunligini toping.", "2"],
    "$f'(x) = 3x^2 - 12x + 9 = 3(x - 1)(x - 3)$. a) $f'(0) = 9$. b) $f' < 0$ da $(1;\\ 3)$ — uzunligi $2$.", 1350),
  ...open(9, "Ochiq topshiriq · Integral", "Aniq integrallarni hisoblang.", ["$\\int_0^3 (2x + 1)\\,dx$", "12"], ["$\\int_1^2 4x^3\\,dx$", "15"],
    "a) $(x^2 + x)\\big|_0^3 = 12$. b) $x^4\\big|_1^2 = 16 - 1 = 15$.", 1300),
  ...open(10, "Ochiq topshiriq · Trigonometriya", "Hisoblang.", ["$\\sin^2 30^\\circ + \\cos^2 60^\\circ$", "0.5"], ["$\\operatorname{tg} 45^\\circ \\cdot \\operatorname{ctg} 45^\\circ + \\cos 0^\\circ$", "2"],
    "a) $\\frac{1}{4} + \\frac{1}{4} = \\frac{1}{2}$. b) $1 \\cdot 1 + 1 = 2$.", 1100),
  ...open(11, "Ochiq topshiriq · Foizlar", "Mahsulot narxi $80\\,000$ so‘m, unga $15\\%$ chegirma qilindi.", ["Chegirma necha so‘m?", "12000"], ["Mahsulotning yangi narxini toping (so‘m).", "68000"],
    "a) $80\\,000 \\cdot 0{,}15 = 12\\,000$. b) $80\\,000 - 12\\,000 = 68\\,000$.", 1000),
  ...open(12, "Ochiq topshiriq · Kombinatorika", "Kombinatorika.", ["4 xil kitobni tokchaga necha xil usulda terish mumkin?", "24"], ["7 kishidan 3 kishilik guruhni necha xil usulda tanlash mumkin?", "35"],
    "a) $4! = 24$. b) $C_7^3 = \\frac{7 \\cdot 6 \\cdot 5}{6} = 35$.", 1200),
  ...open(13, "Ochiq topshiriq · Ehtimollik", "Ikkita o‘yin kubigi tashlandi (javobni kasr ko‘rinishida yozish mumkin, masalan 1/4).", ["Tushgan ochkolar yig‘indisi 7 bo‘lish ehtimolini toping.", "1/6"], ["Ikkalasida ham 6 tushish ehtimolini toping.", "1/36"],
    "36 ta teng imkoniyatli natija. a) $(1,6), (2,5), …, (6,1)$ — 6 ta: $\\frac{6}{36} = \\frac{1}{6}$. b) $\\frac{1}{36}$.", 1250),
  ...open(14, "Ochiq topshiriq · Progressiyalar", "Geometrik progressiyada $b_1 = 81$, $q = \\frac{1}{3}$.", ["$b_4$ ni toping.", "3"], ["Cheksiz kamayuvchi progressiya yig‘indisini toping.", "121.5"],
    "a) $81 \\cdot \\frac{1}{27} = 3$. b) $S = \\frac{81}{1 - \\frac{1}{3}} = 121{,}5$.", 1300),
  ...open(15, "Ochiq topshiriq · Tengsizliklar", "$x^2 - 5x - 6 \\le 0$ tengsizlik berilgan.", ["Tengsizlikning butun yechimlari sonini toping.", "8"], ["Tengsizlikning eng katta yechimini toping.", "6"],
    "$(x - 6)(x + 1) \\le 0 \\Rightarrow -1 \\le x \\le 6$. a) $-1, 0, …, 6$ — 8 ta. b) $6$.", 1250),
  ...open(16, "Ochiq topshiriq · Stereometriya", "Silindrning asos radiusi $3$, balandligi $5$.", ["Hajmi $V = k\\pi$ bo‘lsa, $k$ ni toping.", "45"], ["Yon sirti $S = m\\pi$ bo‘lsa, $m$ ni toping.", "30"],
    "a) $V = \\pi \\cdot 9 \\cdot 5 = 45\\pi$. b) $S = 2\\pi \\cdot 3 \\cdot 5 = 30\\pi$.", 1200),
  ...open(17, "Ochiq topshiriq · Vektorlar", "$\\vec{a}(3;\\ 0)$ va $\\vec{b}(0;\\ 4)$ vektorlar berilgan.", ["$\\vec{a} \\cdot \\vec{b}$ skalyar ko‘paytmani toping.", "0"], ["$|\\vec{a} + \\vec{b}|$ ni toping.", "5"],
    "a) $3 \\cdot 0 + 0 \\cdot 4 = 0$ (vektorlar perpendikulyar). b) $\\vec{a} + \\vec{b} = (3;\\ 4)$, uzunligi $5$.", 1150),
  ...open(18, "Ochiq topshiriq · Modulli tenglama", "$|2x - 3| = 7$ tenglama berilgan.", ["Katta ildizini toping.", "5"], ["Ildizlar ko‘paytmasini toping.", "-10"],
    "$2x - 3 = 7 \\Rightarrow x = 5$; $2x - 3 = -7 \\Rightarrow x = -2$. b) $5 \\cdot (-2) = -10$.", 1200),
  ...open(19, "Ochiq topshiriq · Matnli masala", "Poyezd 3 soatda 240 km yo‘l bosdi.", ["Poyezdning tezligini toping (km/soat).", "80"], ["Shu tezlikda 5,5 soatda necha km yuradi?", "440"],
    "a) $240 : 3 = 80$. b) $80 \\cdot 5{,}5 = 440$.", 950),
  ...open(20, "Ochiq topshiriq · Kasrlar", "Hisoblang.", ["$\\left(\\frac{2}{3} + \\frac{1}{6}\\right) : \\frac{5}{12}$", "2"], ["$0{,}25 \\cdot 12 - 1{,}5$", "1.5"],
    "a) $\\frac{5}{6} \\cdot \\frac{12}{5} = 2$. b) $3 - 1{,}5 = 1{,}5$.", 1050),
];
