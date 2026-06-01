// Atomic data for the interactive collider app.
// We keep this file dependency-free so it can run in a browser, local server, or Electron.
// Atomic masses are rounded display values; first ionization energies are representative values
// for common elements and a fallback model is used for the rest.

const RAW_ELEMENTS = [
  ['H','Hydrogen',1.008,13.598], ['He','Helium',4.0026,24.587], ['Li','Lithium',6.94,5.392], ['Be','Beryllium',9.0122,9.323],
  ['B','Boron',10.81,8.298], ['C','Carbon',12.011,11.260], ['N','Nitrogen',14.007,14.534], ['O','Oxygen',15.999,13.618],
  ['F','Fluorine',18.998,17.423], ['Ne','Neon',20.180,21.565], ['Na','Sodium',22.990,5.139], ['Mg','Magnesium',24.305,7.646],
  ['Al','Aluminium',26.982,5.986], ['Si','Silicon',28.085,8.152], ['P','Phosphorus',30.974,10.487], ['S','Sulfur',32.06,10.360],
  ['Cl','Chlorine',35.45,12.968], ['Ar','Argon',39.948,15.760], ['K','Potassium',39.098,4.341], ['Ca','Calcium',40.078,6.113],
  ['Sc','Scandium',44.956,6.561], ['Ti','Titanium',47.867,6.828], ['V','Vanadium',50.942,6.746], ['Cr','Chromium',51.996,6.767],
  ['Mn','Manganese',54.938,7.434], ['Fe','Iron',55.845,7.902], ['Co','Cobalt',58.933,7.881], ['Ni','Nickel',58.693,7.640],
  ['Cu','Copper',63.546,7.726], ['Zn','Zinc',65.38,9.394], ['Ga','Gallium',69.723,5.999], ['Ge','Germanium',72.630,7.899],
  ['As','Arsenic',74.922,9.789], ['Se','Selenium',78.971,9.752], ['Br','Bromine',79.904,11.814], ['Kr','Krypton',83.798,14.000],
  ['Rb','Rubidium',85.468,4.177], ['Sr','Strontium',87.62,5.695], ['Y','Yttrium',88.906,6.217], ['Zr','Zirconium',91.224,6.634],
  ['Nb','Niobium',92.906,6.759], ['Mo','Molybdenum',95.95,7.092], ['Tc','Technetium',98,7.28], ['Ru','Ruthenium',101.07,7.361],
  ['Rh','Rhodium',102.91,7.459], ['Pd','Palladium',106.42,8.337], ['Ag','Silver',107.87,7.576], ['Cd','Cadmium',112.41,8.994],
  ['In','Indium',114.82,5.786], ['Sn','Tin',118.71,7.344], ['Sb','Antimony',121.76,8.608], ['Te','Tellurium',127.60,9.010],
  ['I','Iodine',126.90,10.451], ['Xe','Xenon',131.29,12.130], ['Cs','Caesium',132.91,3.894], ['Ba','Barium',137.33,5.212],
  ['La','Lanthanum',138.91,5.577], ['Ce','Cerium',140.12,5.539], ['Pr','Praseodymium',140.91,5.464], ['Nd','Neodymium',144.24,5.525],
  ['Pm','Promethium',145,5.55], ['Sm','Samarium',150.36,5.644], ['Eu','Europium',151.96,5.670], ['Gd','Gadolinium',157.25,6.150],
  ['Tb','Terbium',158.93,5.864], ['Dy','Dysprosium',162.50,5.939], ['Ho','Holmium',164.93,6.022], ['Er','Erbium',167.26,6.108],
  ['Tm','Thulium',168.93,6.184], ['Yb','Ytterbium',173.05,6.254], ['Lu','Lutetium',174.97,5.426], ['Hf','Hafnium',178.49,6.825],
  ['Ta','Tantalum',180.95,7.550], ['W','Tungsten',183.84,7.864], ['Re','Rhenium',186.21,7.834], ['Os','Osmium',190.23,8.438],
  ['Ir','Iridium',192.22,8.967], ['Pt','Platinum',195.08,8.959], ['Au','Gold',196.97,9.226], ['Hg','Mercury',200.59,10.438],
  ['Tl','Thallium',204.38,6.108], ['Pb','Lead',207.2,7.417], ['Bi','Bismuth',208.98,7.286], ['Po','Polonium',209,8.417],
  ['At','Astatine',210,9.30], ['Rn','Radon',222,10.748], ['Fr','Francium',223,4.073], ['Ra','Radium',226,5.279],
  ['Ac','Actinium',227,5.17], ['Th','Thorium',232.04,6.08], ['Pa','Protactinium',231.04,5.89], ['U','Uranium',238.03,6.194],
  ['Np','Neptunium',237,6.266], ['Pu','Plutonium',244,6.026], ['Am','Americium',243,5.974], ['Cm','Curium',247,5.991],
  ['Bk','Berkelium',247,6.198], ['Cf','Californium',251,6.282], ['Es','Einsteinium',252,6.42], ['Fm','Fermium',257,6.50],
  ['Md','Mendelevium',258,6.58], ['No','Nobelium',259,6.65], ['Lr','Lawrencium',266,4.9], ['Rf','Rutherfordium',267,6.0],
  ['Db','Dubnium',268,6.8], ['Sg','Seaborgium',269,7.8], ['Bh','Bohrium',270,7.7], ['Hs','Hassium',277,7.6],
  ['Mt','Meitnerium',278,8.0], ['Ds','Darmstadtium',281,8.1], ['Rg','Roentgenium',282,8.3], ['Cn','Copernicium',285,8.7],
  ['Nh','Nihonium',286,7.3], ['Fl','Flerovium',289,8.4], ['Mc','Moscovium',290,7.4], ['Lv','Livermorium',293,8.0],
  ['Ts','Tennessine',294,7.2], ['Og','Oganesson',294,8.5]
];

const ORBITALS = [
  [1, 's', 2], [2, 's', 2], [2, 'p', 6], [3, 's', 2], [3, 'p', 6], [4, 's', 2],
  [3, 'd', 10], [4, 'p', 6], [5, 's', 2], [4, 'd', 10], [5, 'p', 6], [6, 's', 2],
  [4, 'f', 14], [5, 'd', 10], [6, 'p', 6], [7, 's', 2], [5, 'f', 14], [6, 'd', 10], [7, 'p', 6]
];

const PERIODS = [2, 10, 18, 36, 54, 86, 118];

function periodOfZ(z) {
  return PERIODS.findIndex(max => z <= max) + 1;
}

function familyOfZ(z) {
  if (z === 1) return 'Reactive nonmetal';
  if ([2,10,18,36,54,86,118].includes(z)) return 'Noble gas';
  if ([3,11,19,37,55,87].includes(z)) return 'Alkali metal';
  if ([4,12,20,38,56,88].includes(z)) return 'Alkaline earth metal';
  if (z >= 57 && z <= 71) return 'Lanthanide';
  if (z >= 89 && z <= 103) return 'Actinide';
  if (z >= 21 && z <= 30 || z >= 39 && z <= 48 || z >= 72 && z <= 80 || z >= 104 && z <= 112) return 'Transition metal';
  if ([5,6,7,8,9,15,16,17,34,35,53].includes(z)) return 'Reactive nonmetal';
  if ([13,31,49,50,81,82,83,84,113,114,115,116].includes(z)) return 'Post-transition';
  return 'Metalloid / synthetic';
}

export function bohrShells(electrons) {
  // Visual shell model, not a full quantum configuration model.
  const capacities = [2, 8, 18, 32, 32, 18, 8];
  const shells = [];
  let remaining = Math.max(0, Math.round(electrons));
  for (const cap of capacities) {
    if (remaining <= 0) break;
    const n = Math.min(cap, remaining);
    shells.push(n);
    remaining -= n;
  }
  if (remaining > 0) shells.push(remaining);
  return shells;
}

export function electronConfiguration(electrons) {
  let remaining = Math.max(0, Math.round(electrons));
  const parts = [];
  for (const [n, subshell, cap] of ORBITALS) {
    if (remaining <= 0) break;
    const fill = Math.min(cap, remaining);
    parts.push(`${n}${subshell}${superscript(fill)}`);
    remaining -= fill;
  }
  return parts.join(' ');
}

function superscript(n) {
  const m = {'0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','-':'⁻'};
  return String(n).split('').map(c => m[c] ?? c).join('');
}

export function estimateNeutrons(z, atomicWeight) {
  const roundedA = Math.max(z, Math.round(atomicWeight || z * (z < 20 ? 2 : 2.45)));
  return Math.max(0, roundedA - z);
}

export function fallbackIonizationEv(z) {
  // A smooth educational fallback for synthetic/heavy elements; actual values can differ substantially.
  const period = periodOfZ(z);
  const nobleBoost = [2,10,18,36,54,86,118].includes(z) ? 5.5 : 0;
  const alkaliDip = [3,11,19,37,55,87].includes(z) ? -2.0 : 0;
  return Math.max(3.2, 7.2 + 3.3 / period + nobleBoost + alkaliDip + 0.75 * Math.sin(z * 0.9));
}

export const ELEMENTS = RAW_ELEMENTS.map((row, i) => {
  const z = i + 1;
  const [symbol, name, atomicWeight, ionization] = row;
  const neutrons = estimateNeutrons(z, atomicWeight);
  return Object.freeze({
    Z: z,
    symbol,
    name,
    atomicWeight,
    massNumber: z + neutrons,
    commonNeutrons: neutrons,
    firstIonizationEv: ionization || fallbackIonizationEv(z),
    period: periodOfZ(z),
    family: familyOfZ(z),
    neutralShells: bohrShells(z),
    neutralConfiguration: electronConfiguration(z)
  });
});

export const ELEMENT_BY_Z = new Map(ELEMENTS.map(el => [el.Z, el]));
export const ELEMENT_BY_SYMBOL = new Map(ELEMENTS.map(el => [el.symbol.toLowerCase(), el]));

export function getElementByZ(z) {
  return ELEMENT_BY_Z.get(Math.max(1, Math.min(118, Math.round(z)))) ?? ELEMENTS[0];
}

export function isKnownElementZ(z) {
  return Number.isFinite(z) && z >= 1 && z <= 118;
}
