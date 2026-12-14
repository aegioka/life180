// Life180 2026 reading assignments, in Bible order, with Numbers 28 included on Old Testament day 21.
const sections = [
  ['Old Testament', `
GEN 1-7 8-14 15-21 22-28 29-35 36-42 43-50
EXO 1-7 8-14 15-21 22-28 29-35 36-40
LEV 1-7 8-14 15-21 22-27
NUM 1-7 8-14 15-21 22-28 29-36
DEU 1-7 8-14 15-21 22-28 29-34
JOS 1-9 10-17 18-24
JDG 1-7 8-14 15-21
RUT 1-4
1SA 1-8 9-16 17-24 25-31
2SA 1-8 9-16 17-24
1KI 1-7 8-14 15-22
2KI 1-6 7-13 14-19 20-25
1CH 1-7 8-14 15-22 23-29
2CH 1-6 7-12 13-18 19-24 25-31 32-36
EZR 1-5 6-10
NEH 1-7 8-13
EST 1-5 6-10
JOB 1-6 7-12 13-18 19-24 25-30 31-36 37-42
PSA 1-6 7-12 13-18 19-24 25-30 31-36 37-42 43-48 49-54 55-60 61-66 67-72 73-78 79-84 85-90 91-96 97-102 103-107 108-113 114-119 120-125 126-131 132-137 138-143 144-150
PRO 1-8 9-16 17-24 25-31
ECC 1-6 7-12
SNG 1-8
ISA 1-6 7-12 13-18 19-24 25-30 31-36 37-42 43-48 49-54 55-60 61-66
JER 1-8 9-16 17-24 25-32 33-40 41-48 49-52
LAM 1-5
EZK 1-8 9-16 17-24 25-32 33-40 41-48
DAN 1-6 7-12
HOS 1-7 8-14
JOL 1-3+AMO:1-9
OBA 1+JON:1-4
MIC 1-7
NAM 1-3+HAB:1-3
ZEP 1-3+HAG:1-2
ZEC 1-7 8-14
MAL 1-4`],
  ['New Testament', `
MAT 1-7 8-14 15-21 22-28
MRK 1-8 9-16
LUK 1-6 7-12 13-18 19-24
JHN 1-7 8-14 15-21
ACT 1-7 8-13 14-21 22-28
ROM 1-6 7-12 13-16
1CO 1-8 9-16
2CO 1-6 7-13
GAL 1-6
EPH 1-6
PHP 1-4
COL 1-4
1TH 1-5+2TH:1-3
1TI 1-6
2TI 1-4
TIT 1-3+PHM:1
HEB 1-7 8-13
JAS 1-5
1PE 1-5+2PE:1-3
1JN 1-5+2JN:1+3JN:1+JUD:1
REV 1-7 8-14 15-22`],
];

export const plan = sections.flatMap(([section, rows]) => rows.trim().split('\n').flatMap(row => {
  const [defaultBook, ...days] = row.split(' ');
  return days.map(day => ({
    section,
    passages: day.split('+').map((part, index) => {
      const [book, range] = index === 0 ? [defaultBook, part] : part.split(':');
      const [first, last = first] = range.split('-').map(Number);
      return { book, first, last };
    }),
  }));
})).map((day, index) => ({
  ...day,
  id: index + 1,
  number: index + 1,
  sectionDay: index < 140 ? index + 1 : index - 139,
}));

const newTestamentStart = plan.findIndex(day => day.section === 'New Testament');
const newFirstPlan = [...plan.slice(newTestamentStart), ...plan.slice(0, newTestamentStart)]
  .map((day, index) => ({ ...day, number: index + 1 }));

export function planFor(order) {
  // Day numbers follow the chosen order; checkmarks use IDs shared by both orders.
  return order === 'new-first' ? newFirstPlan : plan;
}
