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

/** Une mesure : une suite d'emplacements, chacun contenant un accord (ou rien). */
export type Mesure = Note[][]
/** Un emplacement tel qu'il est placé sur une ligne. */
export interface Case { mesure: number; rang: number; accord: Note[]; finDeMesure: boolean }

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
    mesure.forEach((accord, rang) => {
      if (ligne.length === capacite) fermer()
      ligne.push({ mesure: m, rang, accord, finDeMesure: rang === mesure.length - 1 })
    })
  })
  fermer()
  return lignes
}

export const TITRE_MAX = 120
const MESURES_MAX = 200
const COLONNES_MAX = 200 // par mesure
const NOTES_MAX = 30 // par accord

/** Ce qu'un relevé enregistre. */
export interface Releve { cle: Cle; armure: number; mesures: Mesure[] }

/** Vérifie et nettoie un relevé reçu de l'extérieur ; null s'il n'est pas valable. */
export function lireReleve(brut: unknown): Releve | null {
  const r = brut as Partial<Releve> | null
  if (!r || (r.cle !== 'sol' && r.cle !== 'fa')) return null
  if (!Number.isInteger(r.armure) || Math.abs(r.armure as number) > 7) return null
  if (!Array.isArray(r.mesures) || r.mesures.length < 1 || r.mesures.length > MESURES_MAX) return null
  const mesures: Mesure[] = []
  for (const m of r.mesures) {
    if (!Array.isArray(m) || m.length < 1 || m.length > COLONNES_MAX) return null
    const mesure: Mesure = []
    for (const accord of m) {
      if (!Array.isArray(accord) || accord.length > NOTES_MAX) return null
      const notes: Note[] = []
      for (const n of accord) {
        if (!n || !Number.isInteger(n.d) || n.d < 0 || n.d > 70) return null
        if (n.a !== null && n.a !== -1 && n.a !== 0 && n.a !== 1) return null
        notes.push({ d: n.d, a: n.a })
      }
      mesure.push(notes)
    }
    mesures.push(mesure)
  }
  return { cle: r.cle, armure: r.armure as number, mesures }
}
