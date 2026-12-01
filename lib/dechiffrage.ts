/**
 * Calculs de l'outil « Noms des notes ». Une hauteur est repérée par son rang
 * diatonique : octave × 7 + degré (Do = 0). Le Do du milieu (Do4) vaut 28.
 */
export type Cle = 'sol' | 'fa'
/** -1 bémol, 0 bécarre, 1 dièse ; null = la note suit l'armure. */
export type Alteration = -1 | 0 | 1 | null
export interface Note { d: number; a: Alteration }

const NOMS = ['Do', 'Ré', 'Mi', 'Fa', 'Sol', 'La', 'Si']
export const SIGNES: Record<string, string> = { '-1': '♭', '0': '♮', '1': '♯' }

/** Degrés altérés, dans l'ordre d'apparition à la clé. */
const ORDRE_DIESES = [3, 0, 4, 1, 5, 2, 6] // Fa Do Sol Ré La Mi Si
const ORDRE_BEMOLS = [6, 2, 5, 1, 4, 0, 3] // Si Mi La Ré Sol Do Fa

/** Position (en clé de sol) de chaque signe de l'armure. */
const PLACE_DIESES = [38, 35, 39, 36, 33, 37, 34]
const PLACE_BEMOLS = [34, 37, 33, 36, 32, 35, 31]

const MAJEURES = ['Do♭', 'Sol♭', 'Ré♭', 'La♭', 'Mi♭', 'Si♭', 'Fa', 'Do', 'Sol', 'Ré', 'La', 'Mi', 'Si', 'Fa♯', 'Do♯']

/** Rang de la ligne du bas de la portée. */
export const ligneDuBas = (cle: Cle) => (cle === 'sol' ? 30 : 18)
/** Décalage entre la clé de sol et la clé de fa, à position égale sur la portée. */
export const DECALAGE_CLE = 12

/** `armure` : nombre de dièses (positif) ou de bémols (négatif), de -7 à 7. */
export function libelleArmure(armure: number): string {
  const n = Math.abs(armure)
  const signes = armure === 0 ? 'Rien à la clé' : `${n} ${armure > 0 ? '♯' : '♭'} à la clé`
  return `${signes} (${MAJEURES[armure + 7]} majeur)`
}

export function signesArmure(armure: number, cle: Cle): { d: number; signe: string }[] {
  const places = armure > 0 ? PLACE_DIESES : PLACE_BEMOLS
  return places.slice(0, Math.abs(armure)).map((d) => ({
    d: cle === 'sol' ? d : d - 14,
    signe: armure > 0 ? '♯' : '♭',
  }))
}

export function nomDeNote(note: Note, armure: number): string {
  const degre = ((note.d % 7) + 7) % 7
  if (note.a !== null) return NOMS[degre] + SIGNES[String(note.a)]
  const ordre = armure > 0 ? ORDRE_DIESES : ORDRE_BEMOLS
  const alteree = ordre.slice(0, Math.abs(armure)).includes(degre)
  return NOMS[degre] + (alteree ? (armure > 0 ? '♯' : '♭') : '')
}

/**
 * Un clic sur une position : pose la note, change son altération si elle diffère,
 * sinon la retire.
 */
export function basculer(accord: Note[], d: number, a: Alteration): Note[] {
  const existante = accord.find((n) => n.d === d)
  if (!existante) return [...accord, { d, a }]
  if (existante.a !== a) return accord.map((n) => (n.d === d ? { d, a } : n))
  return accord.filter((n) => n.d !== d)
}

/* ─── Durées ─────────────────────────────────────────────────────────────────
 * Les durées se comptent en doubles croches : ronde 16, blanche 8, noire 4,
 * croche 2, double 1.
 */
export type Figure = 16 | 8 | 4 | 2 | 1
export const FIGURES: { v: Figure; nom: string }[] = [
  { v: 16, nom: 'Ronde' }, { v: 8, nom: 'Blanche' }, { v: 4, nom: 'Noire' },
  { v: 2, nom: 'Croche' }, { v: 1, nom: 'Double' },
]

/** Un emplacement : un accord (ou un silence) et sa durée. `liee` : prolongée sur la suivante. */
export interface Colonne { notes: Note[]; v: Figure; point: boolean; silence: boolean; liee: boolean }
export const colonneVide = (): Colonne => ({ notes: [], v: 4, point: false, silence: false, liee: false })

/** Une colonne sans note ni silence n'existe pas pour le rythme. */
export const occupee = (c: Colonne) => c.silence || c.notes.length > 0
export const duree = (c: Colonne) => (occupee(c) ? c.v * (c.point ? 1.5 : 1) : 0)

export const CHIFFRAGES = {
  '4/4': { total: 16, temps: 4, groupe: 4 },
  '3/4': { total: 12, temps: 4, groupe: 4 },
  '2/4': { total: 8, temps: 4, groupe: 4 },
  '2/2': { total: 16, temps: 8, groupe: 8 },
} as const
export type Chiffrage = keyof typeof CHIFFRAGES
export const TEMPO_MIN = 30
export const TEMPO_MAX = 240
/** La figure que compte le tempo (♩ = 120 : à la noire), en doubles croches. */
export const UNITES_TEMPO = [{ v: 4, nom: 'à la noire' }, { v: 8, nom: 'à la blanche' }] as const
export type UniteTempo = (typeof UNITES_TEMPO)[number]['v']

/** Une mesure : une suite d'emplacements. */
export type Mesure = Colonne[]
/** Un emplacement tel qu'il est placé sur une ligne. */
export interface Case { mesure: number; rang: number; colonne: Colonne; finDeMesure: boolean }

/**
 * Répartit les mesures sur des lignes de `capacite` emplacements. Une mesure
 * reste entière sur sa ligne ; seule une mesure plus longue qu'une ligne se
 * poursuit sur les suivantes (sans barre à la coupure).
 */
export function mettreEnLignes(mesures: Mesure[], capacite: number): Case[][] {
  const lignes: Case[][] = []
  let ligne: Case[] = []
  const fermer = () => { if (ligne.length) lignes.push(ligne); ligne = [] }
  mesures.forEach((mesure, m) => {
    if (ligne.length + mesure.length > capacite) fermer()
    mesure.forEach((colonne, rang) => {
      if (ligne.length === capacite) fermer()
      ligne.push({ mesure: m, rang, colonne, finDeMesure: rang === mesure.length - 1 })
    })
  })
  fermer()
  return lignes
}

/**
 * Croches et doubles à relier par une barre : des colonnes voisines d'une même
 * mesure, dans le même temps (le même demi-temps en 2/2 : quatre croches).
 * Renvoie des groupes d'indices dans la ligne, d'au moins deux colonnes.
 */
export function groupesDeBarres(cases: Case[], mesures: Mesure[], chiffrage: Chiffrage): number[][] {
  const taille = CHIFFRAGES[chiffrage].groupe
  const groupes: number[][] = []
  let courant: number[] = [], cle = ''
  const fermer = () => { if (courant.length > 1) groupes.push(courant); courant = []; cle = '' }
  cases.forEach((c, i) => {
    const col = c.colonne
    const debut = mesures[c.mesure].slice(0, c.rang).reduce((t, x) => t + duree(x), 0)
    const fenetre = Math.floor(debut / taille)
    const reliable = col.notes.length > 0 && !col.silence && col.v <= 2 && debut + duree(col) <= (fenetre + 1) * taille
    if (!reliable) { fermer(); return }
    const ici = `${c.mesure}:${fenetre}`
    if (ici !== cle) fermer()
    cle = ici
    courant.push(i)
  })
  fermer()
  return groupes
}

/* ─── Lecture ────────────────────────────────────────────────────────────── */

/**
 * Swing ternaire : dans chaque noire, la première croche dure les deux tiers et
 * la seconde le dernier tiers.
 */
export function avecSwing(position: number): number {
  const base = Math.floor(position / 4) * 4, r = position - base
  return base + (r <= 2 ? (r * 4) / 3 : 8 / 3 + ((r - 2) * 2) / 3)
}

export interface Intervalle { debut: number; fin: number }
export interface Partition {
  /** Les bips : les notes liées n'en forment qu'un. */
  sons: Intervalle[]
  /** Où se trouve la lecture à chaque instant, pour colorer la colonne jouée. */
  reperes: (Intervalle & { mesure: number; rang: number })[]
  /** Les temps du métronome ; `fort` sur le premier temps de chaque mesure. */
  temps: { a: number; fort: boolean }[]
  total: number
}

/**
 * Déroule les mesures dans le temps (en doubles croches). Une mesure incomplète
 * est complétée par du silence ; une mesure trop longue repousse la suivante.
 */
export function derouler(mesures: Mesure[], chiffrage: Chiffrage, swing: boolean): Partition {
  const { total, temps: pas } = CHIFFRAGES[chiffrage]
  const place = (p: number) => (swing ? avecSwing(p) : p)
  const colonnes: { c: Colonne; a: number; b: number; mesure: number; rang: number }[] = []
  const temps: Partition['temps'] = []
  let curseur = 0
  mesures.forEach((mesure, m) => {
    const depart = curseur
    mesure.forEach((c, rang) => {
      if (!occupee(c)) return
      colonnes.push({ c, a: curseur, b: curseur + duree(c), mesure: m, rang })
      curseur += duree(c)
    })
    const fin = Math.max(curseur, depart + total)
    for (let p = depart; p < fin; p += pas) temps.push({ a: p, fort: p === depart })
    curseur = fin
  })

  const sons: Intervalle[] = []
  for (let i = 0; i < colonnes.length; i++) {
    if (colonnes[i].c.silence) continue
    let j = i
    // Une liaison ne prolonge que vers une note qui suit sans interruption.
    while (colonnes[j].c.liee && colonnes[j + 1] && !colonnes[j + 1].c.silence && colonnes[j + 1].a === colonnes[j].b) j++
    sons.push({ debut: place(colonnes[i].a), fin: place(colonnes[j].b) })
    i = j
  }
  return {
    sons,
    reperes: colonnes.map((x) => ({ debut: place(x.a), fin: place(x.b), mesure: x.mesure, rang: x.rang })),
    temps,
    total: curseur,
  }
}

/* ─── Relevé enregistré ──────────────────────────────────────────────────── */

export const TITRE_MAX = 120
const MESURES_MAX = 200
const COLONNES_MAX = 200 // par mesure
const NOTES_MAX = 30 // par accord

/** Ce qu'un relevé enregistre. */
export interface Releve {
  cle: Cle; armure: number; chiffrage: Chiffrage; tempo: number; unite: UniteTempo; swing: boolean; mesures: Mesure[]
}

function lireNotes(brut: unknown): Note[] | null {
  if (!Array.isArray(brut) || brut.length > NOTES_MAX) return null
  const notes: Note[] = []
  for (const n of brut) {
    if (!n || !Number.isInteger(n.d) || n.d < 0 || n.d > 70) return null
    if (n.a !== null && n.a !== -1 && n.a !== 0 && n.a !== 1) return null
    notes.push({ d: n.d, a: n.a })
  }
  return notes
}

/** Une colonne enregistrée avant les durées n'était qu'une liste de notes : elle devient une noire. */
function lireColonne(brut: any): Colonne | null {
  if (Array.isArray(brut)) {
    const notes = lireNotes(brut)
    return notes && { ...colonneVide(), notes }
  }
  const notes = lireNotes(brut?.notes)
  if (!notes || !FIGURES.some((f) => f.v === brut.v)) return null
  const silence = brut.silence === true
  return {
    notes: silence ? [] : notes,
    v: brut.v,
    point: brut.point === true && brut.v !== 1,
    silence,
    liee: brut.liee === true && !silence,
  }
}

/** Vérifie et nettoie un relevé reçu de l'extérieur ; null s'il n'est pas valable. */
export function lireReleve(brut: unknown): Releve | null {
  const r = brut as Partial<Releve> | null
  if (!r || (r.cle !== 'sol' && r.cle !== 'fa')) return null
  if (!Number.isInteger(r.armure) || Math.abs(r.armure as number) > 7) return null
  if (!Array.isArray(r.mesures) || r.mesures.length < 1 || r.mesures.length > MESURES_MAX) return null
  const mesures: Mesure[] = []
  for (const m of r.mesures as unknown[]) {
    if (!Array.isArray(m) || m.length < 1 || m.length > COLONNES_MAX) return null
    const mesure: Mesure = []
    for (const brutColonne of m) {
      const colonne = lireColonne(brutColonne)
      if (!colonne) return null
      mesure.push(colonne)
    }
    mesures.push(mesure)
  }
  const tempo = Number.isInteger(r.tempo) && r.tempo! >= TEMPO_MIN && r.tempo! <= TEMPO_MAX ? r.tempo! : 80
  const chiffrage = r.chiffrage && Object.prototype.hasOwnProperty.call(CHIFFRAGES, r.chiffrage) ? r.chiffrage : '4/4'
  // Avant le choix de la figure, le tempo comptait le temps de la mesure : on garde la même vitesse.
  const unite = r.unite === 4 || r.unite === 8 ? r.unite : CHIFFRAGES[chiffrage].temps
  return { cle: r.cle, armure: r.armure as number, chiffrage, tempo, unite, swing: r.swing === true, mesures }
}
