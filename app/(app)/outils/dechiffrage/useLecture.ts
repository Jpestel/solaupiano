'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CHIFFRAGES, derouler, type Chiffrage, type Mesure, type UniteTempo } from '@/lib/dechiffrage'

export interface Position { mesure: number; rang: number }

/** Un bip avec une montée et une descente courtes, pour éviter les claquements. */
function bip(ctx: AudioContext, quand: number, longueur: number, frequence: number, volume: number) {
  const osc = ctx.createOscillator(), gain = ctx.createGain()
  osc.frequency.value = frequence
  osc.connect(gain)
  gain.connect(ctx.destination)
  gain.gain.setValueAtTime(0, quand)
  gain.gain.linearRampToValueAtTime(volume, quand + 0.008)
  gain.gain.setValueAtTime(volume, quand + Math.max(0.01, longueur - 0.025))
  gain.gain.linearRampToValueAtTime(0, quand + longueur)
  osc.start(quand)
  osc.stop(quand + longueur + 0.01)
}

/**
 * Lecture rythmique : une mesure de décompte, puis un bip grave par note (aussi
 * long qu'elle) et, au choix, des clics de métronome. S'arrête dès que la
 * musique, la mesure, le tempo ou le swing changent.
 */
export function useLecture(
  mesures: Mesure[], chiffrage: Chiffrage, tempo: number, unite: UniteTempo, swing: boolean, metronome: boolean,
) {
  const [enCours, setEnCours] = useState(false)
  const [position, setPosition] = useState<Position | null>(null)
  const [erreur, setErreur] = useState('')
  const audio = useRef<AudioContext | null>(null)
  const image = useRef(0)

  const arreter = useCallback(() => {
    cancelAnimationFrame(image.current)
    audio.current?.close().catch(() => {})
    audio.current = null
    setEnCours(false)
    setPosition(null)
  }, [])

  useEffect(() => arreter, [arreter, mesures, chiffrage, tempo, unite, swing, metronome])

  /** `jusqua` : nombre de mesures à jouer (les mesures vides de la fin sont ignorées). */
  function lire(jusqua: number) {
    arreter()
    setErreur('')
    const Contexte = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Contexte) { setErreur('Le son n’est pas disponible sur ce navigateur.'); return }
    const ctx = new Contexte()
    ctx.resume().catch(() => {})
    audio.current = ctx

    const { total, temps: pas } = CHIFFRAGES[chiffrage]
    const seconde = 60 / tempo / unite // durée d'une double croche
    const partition = derouler(mesures.slice(0, jusqua), chiffrage, swing)
    const depart = ctx.currentTime + 0.15
    const musique = depart + total * seconde

    for (let i = 0; i < total / pas; i++) bip(ctx, depart + i * pas * seconde, 0.05, i ? 1000 : 1500, 0.25)
    if (metronome) partition.temps.forEach((t) => bip(ctx, musique + t.a * seconde, 0.04, t.fort ? 1500 : 1000, 0.12))
    partition.sons.forEach((s) => bip(ctx, musique + s.debut * seconde, Math.max(0.04, (s.fin - s.debut) * seconde * 0.85), 520, 0.3))
    setEnCours(true)

    let precedent = ''
    const suivre = () => {
      if (audio.current !== ctx) return
      const p = (ctx.currentTime - musique) / seconde
      if (p > partition.total + 0.2 / seconde) { arreter(); return }
      const r = partition.reperes.find((x) => p >= x.debut && p < x.fin)
      const ici = r ? `${r.mesure}:${r.rang}` : ''
      if (ici !== precedent) {
        precedent = ici
        setPosition(r ? { mesure: r.mesure, rang: r.rang } : null)
      }
      image.current = requestAnimationFrame(suivre)
    }
    image.current = requestAnimationFrame(suivre)
  }

  return { enCours, position, erreur, lire, arreter }
}
