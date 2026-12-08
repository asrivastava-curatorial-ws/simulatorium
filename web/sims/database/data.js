/* Database simulator — the sample database: the records of an imaginary science museum. Every name and number is made up. */
const FIRST = ['Asha', 'Ravi', 'Meera', 'Arjun', 'Lakshmi', 'Imran', 'Divya', 'Kiran', 'Fatima', 'Suresh', 'Anita', 'Vikram', 'Priya', 'Joseph', 'Nandini', 'Rahul', 'Sana', 'Ganesh', 'Kavya', 'Manoj', 'Deepa', 'Farhan', 'Pooja', 'Naveen', 'Shreya'];
const LAST = ['Rao', 'Kumar', 'Iyer', 'Khan', 'Gowda', 'Nair', 'Reddy', 'Sharma', 'Das', 'Fernandes', 'Patil', 'Menon', 'Singh', 'Hegde', 'Pillai', 'Joshi'];
const CITIES = ['Bengaluru', 'Bengaluru', 'Bengaluru', 'Bengaluru', 'Mysuru', 'Mysuru', 'Chennai', 'Hyderabad', 'Mumbai', 'Kochi', 'Pune', 'Delhi', 'Hubballi', 'Mangaluru', 'Tumakuru'];
const GALLERIES = [[1, 'Engine Hall', 0], [2, 'Fun Science', 0], [3, 'Dinosaur Corner', 0], [4, 'Electrotechnic', 1], [5, 'Space', 1], [6, 'Biotechnology', 2]];
const EXHIBITS = [['Stationary steam engine', 1, 1890, true], ['Jet engine cutaway', 1, 1964, true], ['Wright Flyer replica', 1, 2003, true], ['Water turbine', 1, 1932, false], ['Mirror maze', 2, 2011, true], ['Bernoulli ball', 2, 1998, true], ['Giant kaleidoscope', 2, 2005, true], ['Anti-gravity mirror', 2, 2016, true],
  ['Moving Spinosaurus', 3, 2014, true], ['Fossil dig pit', 3, 2015, true], ['Van de Graaff generator', 4, 1979, true], ['Tesla coil', 4, 1988, false], ['Plasma globe', 4, 2001, true], ['Rocket engine model', 5, 1996, true], ['Moon rock replica', 5, 2009, true], ['Satellite ground station', 5, 2019, true], ['DNA double helix', 6, 2007, true], ['Giant cell walk-through', 6, 2012, true]];
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** the statements that build the sample database */
export function sampleSql() {
  let seed = 20261208; const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296, pick = (a) => a[Math.floor(rnd() * a.length)], int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const out = ['CREATE TABLE galleries (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, floor INTEGER NOT NULL)', 'CREATE TABLE exhibits (id INTEGER PRIMARY KEY, name TEXT NOT NULL, gallery_id INTEGER NOT NULL REFERENCES galleries(id), year INTEGER, working BOOLEAN NOT NULL DEFAULT TRUE)',
    'CREATE TABLE visitors (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, age INTEGER)', 'CREATE TABLE visits (id INTEGER PRIMARY KEY, visitor_id INTEGER NOT NULL REFERENCES visitors(id), exhibit_id INTEGER NOT NULL REFERENCES exhibits(id), day DATE NOT NULL, minutes INTEGER NOT NULL, rating INTEGER)',
    'CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, balance INTEGER NOT NULL)'];
  out.push('INSERT INTO galleries VALUES ' + GALLERIES.map((g) => `(${g[0]}, ${q(g[1])}, ${g[2]})`).join(', '));
  out.push('INSERT INTO exhibits VALUES ' + EXHIBITS.map((e, i) => `(${i + 1}, ${q(e[0])}, ${e[1]}, ${e[2]}, ${e[3]})`).join(', '));
  const visitors = []; for (let i = 1; i <= 200; i++) visitors.push(`(${i}, ${q(pick(FIRST) + ' ' + pick(LAST))}, ${q(pick(CITIES))}, ${rnd() < 0.04 ? 'NULL' : int(7, 74)})`); out.push('INSERT INTO visitors VALUES ' + visitors.join(', '));
  const visits = []; for (let i = 1; i <= 600; i++) { const ex = rnd() < 0.3 ? pick([5, 9, 11, 14]) : int(1, 18), day = int(0, 60), d = new Date(Date.UTC(2026, 9, 1 + day)).toISOString().slice(0, 10); visits.push(`(${i}, ${int(1, 200)}, ${ex}, ${q(d)}, ${int(2, 40)}, ${rnd() < 0.12 ? 'NULL' : int(ex === 9 ? 3 : 1, 5)})`); } out.push('INSERT INTO visits VALUES ' + visits.join(', '));
  out.push("INSERT INTO accounts VALUES (1, 'Ticket counter', 42000), (2, 'Museum shop', 18500), (3, 'Canteen', 9200), (4, 'Workshop fund', 60000)");
  return out;
}
