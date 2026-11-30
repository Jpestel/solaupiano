'use client'

import { useRef, useState } from 'react'
import {
  type Case, type Chiffrage, type Cle, type Colonne, type Mesure, SIGNES,
  groupesDeBarres, ligneDuBas, nomDeNote, signesArmure,
} from '@/lib/dechiffrage'
import type { Position } from './useLecture'

/* Géométrie, en unités du dessin */
const BASE = 240 // ligne du bas de la portée
const PAS = 7 // entre une ligne et l'interligne voisin
export const X0 = 168 // début de la première colonne (après l'armure la plus longue et le chiffrage)
export const COL = 65
const HAUTEUR = 312
const MIN = -9, MAX = 15 // positions autorisées par rapport à la ligne du bas
const HAMPE = 32
export const largeurDessin = (capacite: number) => X0 + capacite * COL + 8

const y = (rang: number) => BASE - rang * PAS

/** Rangs des lignes supplémentaires nécessaires pour une note hors de la portée. */
function lignesSupplementaires(rang: number): number[] {
  const out: number[] = []
  for (let r = -2; r >= rang; r -= 2) out.push(r)
  for (let r = 10; r <= rang; r += 2) out.push(r)
  return out
}

/** Les silences sont dessinés ici : les polices des appareils les affichent mal ou pas du tout. */
function Silence({ x, v, point }: { x: number; v: number; point: boolean }) {
  const crochets = v === 2 ? [y(5)] : v === 1 ? [y(5), y(3)] : []
  return (
    <g>
      {v === 16 && <rect x={x - 8} y={y(6)} width={16} height={6} fill="currentColor" />}
      {v === 8 && <rect x={x - 8} y={y(4) - 6} width={16} height={6} fill="currentColor" />}
      {v === 4 && (
        <path d={`M${x - 3} ${y(7)} L${x + 4} ${y(5) + 1} L${x - 2} ${y(4) + 2} L${x + 5} ${y(2) + 1} C${x - 6} ${y(2) - 3} ${x - 8} ${y(1) + 2} ${x + 1} ${y(0) - 1}`}
          fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {crochets.length > 0 && (
        <line x1={x + 6} y1={y(5) - 2} x2={x - 2} y2={y(v === 2 ? 2 : 0)} stroke="currentColor" strokeWidth={1.8} />
      )}
      {crochets.map((yy, k) => (
        <g key={yy}>
          <circle cx={x - 5 - k * 3} cy={yy} r={3.2} fill="currentColor" />
          <path d={`M${x - 5 - k * 3} ${yy + 2.5} Q ${x - k * 3} ${yy + 5} ${x + 6 - k * 3} ${yy - 2}`} fill="none" stroke="currentColor" strokeWidth={1.8} />
        </g>
      ))}
      {point && <circle cx={x + 13} cy={y(5)} r={2.4} fill="currentColor" />}
    </g>
  )
}

/** Sens de la hampe et position de son extrémité. */
interface Hampe { haut: boolean; bout: number; reliee: boolean }

/** Hampe vers le haut pour des notes plutôt graves, vers le bas pour des notes plutôt aiguës. */
function calculerHampes(cases: Case[], groupes: number[][], bas: number): (Hampe | null)[] {
  const moyenne = (ns: number[]) => ns.reduce((t, n) => t + n, 0) / ns.length
  const rangs = (c: Colonne) => c.notes.map((n) => n.d - bas)
  const hampes: (Hampe | null)[] = cases.map(({ colonne: c }) => {
    if (c.notes.length === 0 || c.v >= 16) return null
    const haut = moyenne(rangs(c)) < 4
    return { haut, reliee: false, bout: haut ? y(Math.max(...rangs(c))) - HAMPE : y(Math.min(...rangs(c))) + HAMPE }
  })
  // Sous une même barre : un seul sens et des extrémités alignées.
  for (const g of groupes) {
    const tous = g.flatMap((i) => rangs(cases[i].colonne))
    const haut = moyenne(tous) < 4
    const bout = haut ? y(Math.max(...tous)) - HAMPE : y(Math.min(...tous)) + HAMPE
    for (const i of g) hampes[i] = { haut, bout, reliee: true }
  }
  return hampes
}

/** Hauteur réellement occupée par une ligne : sur papier, on supprime le vide au-dessus et en dessous. */
function cadrage(cases: Case[], hampes: (Hampe | null)[], bas: number): { haut: number; hauteur: number } {
  let haut = 150, fond = BASE + 28 // clé et armure
  cases.forEach(({ colonne: { notes, liee } }, i) => {
    if (notes.length === 0) return
    if (liee) { // les arcs de liaison dépassent des notes
      haut = Math.min(haut, y(Math.max(...notes.map((n) => n.d - bas))) - 24)
      fond = Math.max(fond, y(Math.min(...notes.map((n) => n.d - bas))) + 24)
    }
    const ecart = notes.length > 1 ? Math.min(18, 104 / (notes.length - 1)) : 18
    haut = Math.min(haut, 116 - (notes.length - 1) * ecart - 18)
    for (const n of notes) {
      haut = Math.min(haut, y(n.d - bas) - 12)
      fond = Math.max(fond, y(n.d - bas) + 12)
    }
    const h = hampes[i]
    if (h) {
      haut = Math.min(haut, h.bout - 5)
      fond = Math.max(fond, h.bout + 5)
    }
  })
  return { haut, hauteur: fond - haut }
}

/** Abscisse de la hampe d'une colonne. */
const xHampe = (i: number, h: Hampe) => X0 + i * COL + COL / 2 + (h.haut ? 6.8 : -6.8)

interface PorteeProps {
  cases: Case[]
  /** Toutes les mesures : le début d'une colonne dans sa mesure dépend des précédentes. */
  mesures: Mesure[]
  /** Colonnes que la largeur du dessin doit contenir, pour garder la même échelle d'une ligne à l'autre. */
  capacite: number
  cle: Cle
  armure: number
  chiffrage: Chiffrage
  /** La première ligne porte le chiffrage de mesure. */
  premiere: boolean
  /** Colonne en train d'être jouée. */
  position?: Position | null
  /** Clic sur la portée. Absent sur la feuille imprimée. */
  onPose?: (mesure: number, rang: number, d: number) => void
  /** Clic sur l'encadré des noms : applique la durée choisie. */
  onDuree?: (mesure: number, rang: number) => void
}

export function Portee({ cases, mesures, capacite, cle, armure, chiffrage, premiere, position, onPose, onDuree }: PorteeProps) {
  const ref = useRef<SVGSVGElement>(null)
  const [survol, setSurvol] = useState<{ c: number; rang: number | null } | null>(null)
  const nombre = cases.length
  const largeur = largeurDessin(capacite)
  const fin = X0 + nombre * COL + 4 // bout de la portée
  const bas = ligneDuBas(cle)
  const imprime = !onPose
  const groupes = groupesDeBarres(cases, mesures, chiffrage)
  const hampes = calculerHampes(cases, groupes, bas)
  const cadre = imprime ? cadrage(cases, hampes, bas) : { haut: 0, hauteur: HAUTEUR }

  /** Colonne visée ; `rang` est nul sur l'encadré des noms. */
  function viser(e: React.PointerEvent | React.MouseEvent) {
    const r = ref.current!.getBoundingClientRect()
    const k = largeur / r.width
    const px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k
    const c = Math.floor((px - X0) / COL), rang = Math.round((BASE - py) / PAS)
    if (c < 0 || c >= nombre) return null
    if (py <= 127) return { c, rang: null }
    return py > 130 && rang >= MIN && rang <= MAX ? { c, rang } : null
  }

  const trait = (x1: number, x2: number, yy: number, key: string) => (
    <line key={key} x1={x1} x2={x2} y1={yy} y2={yy} stroke="currentColor" strokeWidth={1} />
  )

  const [num, den] = chiffrage.split('/')

  return (
    <svg
      ref={ref}
      viewBox={`0 ${cadre.haut} ${largeur} ${cadre.hauteur}`}
      className={`block w-full select-none text-gray-900 ${imprime ? '' : 'cursor-pointer touch-manipulation'}`}
      role="img"
      aria-label={`Portée, mesures ${cases[0].mesure + 1} à ${cases[nombre - 1].mesure + 1}`}
      onPointerMove={(e) => { if (!imprime && e.pointerType === 'mouse') setSurvol(viser(e)) }}
      onPointerLeave={() => setSurvol(null)}
      onClick={(e) => {
        const v = onPose && viser(e)
        if (!v) return
        const { mesure, rang } = cases[v.c]
        if (v.rang === null) onDuree!(mesure, rang)
        else onPose!(mesure, rang, v.rang + bas)
      }}
    >
      {[0, 2, 4, 6, 8].map((r) => trait(6, fin, y(r), `l${r}`))}
      {/* Barres de mesure */}
      {cases.map((c, i) => {
        if (!c.finDeMesure) return null
        const x = i === nombre - 1 ? fin : X0 + (i + 1) * COL
        return <line key={i} x1={x} x2={x} y1={y(8)} y2={y(0)} stroke="currentColor" strokeWidth={1.4} />
      })}
      {cle === 'sol'
        ? <text x={8} y={BASE - 2} fontSize={62} fill="currentColor">𝄞</text>
        : <text x={10} y={BASE - 22} fontSize={44} fill="currentColor">𝄢</text>}
      {signesArmure(armure, cle).map((s, i) => (
        <text key={i} x={54 + i * 11.5} y={y(s.d - bas) + (armure > 0 ? 6 : 4)} fontSize={20} fill="currentColor">{s.signe}</text>
      ))}
      {premiere && [{ t: num, r: 6 }, { t: den, r: 2 }].map((n) => (
        <text key={n.r} x={X0 - 18} y={y(n.r) + 11} textAnchor="middle" fontSize={32} fontWeight={700} fill="currentColor">{n.t}</text>
      ))}

      {cases.map(({ colonne, mesure, rang: place }, i) => {
        const gauche = X0 + i * COL, centre = gauche + COL / 2
        const jouee = position?.mesure === mesure && position?.rang === place
        const hampe = hampes[i]
        const tries = [...colonne.notes].sort((a, b) => a.d - b.d)
        const ecart = tries.length > 1 ? Math.min(18, 104 / (tries.length - 1)) : 18

        // Deux notes voisines (seconde) : l'une passe de l'autre côté de la hampe.
        const aGauche = hampe !== null && !hampe.haut
        const ordre = aGauche ? [...tries].reverse() : tries
        const decalages = new Map<number, number>()
        let precedent: number | null = null, decale = false
        for (const n of ordre) {
          decale = precedent !== null && Math.abs(n.d - precedent) === 1 && !decale
          precedent = n.d
          decalages.set(n.d, decale ? (aGauche ? -12.5 : 12.5) : 0)
        }
        const margeGauche = Math.min(0, ...Array.from(decalages.values()))
        const margeDroite = Math.max(0, ...Array.from(decalages.values()))
        let alterations = 0

        return (
          <g key={i} className={jouee ? 'text-indigo-600' : undefined}>
            {!imprime && (
              <rect x={gauche + 3} y={4} width={COL - 6} height={122} rx={8}
                className={`${jouee ? 'fill-indigo-100' : 'fill-gray-100'} ${survol?.c === i && survol.rang === null ? 'stroke-indigo-500' : ''}`} />
            )}
            {/* Les noms sont empilés comme les notes : la plus aiguë en haut. */}
            {tries.map((n, j) => (
              <text key={n.d} x={centre} y={116 - j * ecart} textAnchor="middle"
                fontSize={Math.min(16, ecart + 2)} fontWeight={600} fill={imprime ? '#000' : undefined} className={imprime ? undefined : 'fill-indigo-700'}>
                {nomDeNote(n, armure)}
              </text>
            ))}
            {colonne.silence && <Silence x={centre} v={colonne.v} point={colonne.point} />}
            {tries.map((n) => {
              const x = centre + decalages.get(n.d)!, rang = n.d - bas
              const decalageAlteration = n.a !== null ? 14 + (alterations++ % 2) * 11 : 0
              const creuse = colonne.v >= 8
              return (
                <g key={n.d}>
                  {lignesSupplementaires(rang).map((r) => trait(x - 11, x + 11, y(r), `s${r}`))}
                  <ellipse cx={x} cy={y(rang)} rx={creuse ? 6.8 : 7.4} ry={creuse ? 5.2 : 5.8} transform={`rotate(-18 ${x} ${y(rang)})`}
                    fill={creuse ? 'none' : 'currentColor'} stroke={creuse ? 'currentColor' : 'none'} strokeWidth={2.2} />
                  {/* Le point se place dans un interligne. */}
                  {colonne.point && <circle cx={centre + margeDroite + 13} cy={y(rang % 2 === 0 ? rang + 1 : rang)} r={2.4} fill="currentColor" />}
                  {n.a !== null && (
                    <text x={centre + margeGauche - decalageAlteration} y={y(rang) + 5} textAnchor="middle" fontSize={17} fill="currentColor">
                      {SIGNES[String(n.a)]}
                    </text>
                  )}
                </g>
              )
            })}
            {hampe && (() => {
              const x = xHampe(i, hampe)
              const attache = y((hampe.haut ? tries[0] : tries[tries.length - 1]).d - bas)
              const crochets = hampe.reliee ? 0 : colonne.v === 2 ? 1 : colonne.v === 1 ? 2 : 0
              const sens = hampe.haut ? 1 : -1
              return (
                <g>
                  <line x1={x} x2={x} y1={attache} y2={hampe.bout} stroke="currentColor" strokeWidth={1.5} />
                  {Array.from({ length: crochets }, (_, f) => (
                    <path key={f} d={`M${x} ${hampe.bout + sens * f * 8} q 11 ${sens * 6} 8 ${sens * 18}`}
                      fill="none" stroke="currentColor" strokeWidth={2.2} />
                  ))}
                </g>
              )
            })()}
          </g>
        )
      })}

      {/* Barres des croches, et seconde barre des doubles. */}
      {groupes.map((g) => {
        const premier = hampes[g[0]]!, dernier = hampes[g[g.length - 1]]!
        const sens = premier.haut ? 1 : -1
        const barre = (x1: number, x2: number, yy: number, key: string) => (
          <rect key={key} x={Math.min(x1, x2) - 0.75} y={yy - 2.5} width={Math.abs(x2 - x1) + 1.5} height={5} fill="currentColor" />
        )
        return (
          <g key={g[0]}>
            {barre(xHampe(g[0], premier), xHampe(g[g.length - 1], dernier), premier.bout, 'p')}
            {g.map((i, k) => {
              if (cases[i].colonne.v !== 1) return null
              const x = xHampe(i, hampes[i]!), yy = premier.bout + sens * 8
              if (k + 1 < g.length && cases[g[k + 1]].colonne.v === 1) return barre(x, xHampe(g[k + 1], hampes[g[k + 1]]!), yy, `s${i}`)
              if (k > 0 && cases[g[k - 1]].colonne.v === 1) return null
              return barre(x, x + (k + 1 < g.length ? 13 : -13), yy, `s${i}`)
            })}
          </g>
        )
      })}

      {/* Liaisons : entre les notes de même hauteur, sinon depuis la plus grave. */}
      {cases.map(({ colonne, mesure, rang }, i) => {
        if (!colonne.liee || colonne.notes.length === 0) return null
        const suite = mesures.flatMap((m, mi) => m.map((c, ri) => ({ c, apres: mi > mesure || (mi === mesure && ri > rang) })))
          .find((x) => x.apres && (x.c.silence || x.c.notes.length > 0))?.c
        if (!suite || suite.silence) return null
        const communes = colonne.notes.filter((n) => suite.notes.some((s) => s.d === n.d))
        const depuis = communes.length ? communes : [[...colonne.notes].sort((a, b) => a.d - b.d)[0]]
        const x1 = X0 + i * COL + COL / 2 + 6
        // Si la suite est à la ligne suivante, l'arc va jusqu'au bout de la portée.
        const j = cases.findIndex((c, k) => k > i && (c.colonne.silence || c.colonne.notes.length > 0))
        const x2 = j >= 0 ? X0 + j * COL + COL / 2 - 6 : fin
        return depuis.map((n) => {
          const dessous = hampes[i] ? hampes[i]!.haut : true
          const yy = y(n.d - bas) + (dessous ? 7 : -7)
          return <path key={`${i}-${n.d}`} d={`M${x1} ${yy} Q ${(x1 + x2) / 2} ${yy + (dessous ? 13 : -13)} ${x2} ${yy}`}
            fill="none" stroke="currentColor" strokeWidth={1.5} />
        })
      })}

      {/* Au survol : les lignes supplémentaires jusqu'à la note visée, comme sur une partition. */}
      {survol && survol.rang !== null && survol.c < nombre && (
        <g className="stroke-indigo-500 pointer-events-none">
          {lignesSupplementaires(survol.rang).map((r) => (
            <line key={r} x1={X0 + survol.c * COL + COL / 2 - 13} x2={X0 + survol.c * COL + COL / 2 + 13}
              y1={y(r)} y2={y(r)} strokeWidth={1.2} />
          ))}
          <ellipse cx={X0 + survol.c * COL + COL / 2} cy={y(survol.rang)} rx={7.4} ry={5.8} fill="none" strokeWidth={1.5} />
        </g>
      )}
    </svg>
  )
}
