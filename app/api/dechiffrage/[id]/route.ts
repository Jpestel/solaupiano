import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { dechiffrageUser, lireEnvoi } from '@/lib/dechiffrage-serveur'

export const dynamic = 'force-dynamic'
type Ctx = { params: { id: string } }
const refus = () => NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
const introuvable = () => NextResponse.json({ error: 'Relevé introuvable.' }, { status: 404 })

/* Chaque requête est limitée à `userId` : personne ne touche au relevé d'un autre. */

export async function GET(_req: Request, { params }: Ctx) {
  const u = await dechiffrageUser()
  if (!u) return refus()
  const releve = await prisma.noteSheet.findFirst({
    where: { id: Number(params.id) || 0, userId: u.userId },
    select: { id: true, title: true, content: true },
  })
  return releve ? NextResponse.json({ releve }) : introuvable()
}

export async function PUT(req: Request, { params }: Ctx) {
  const u = await dechiffrageUser()
  if (!u) return refus()
  const envoi = await lireEnvoi(req)
  if ('erreur' in envoi) return NextResponse.json({ error: envoi.erreur }, { status: 400 })
  const { count } = await prisma.noteSheet.updateMany({
    where: { id: Number(params.id) || 0, userId: u.userId },
    data: { title: envoi.title, content: envoi.content as unknown as Prisma.InputJsonValue },
  })
  return count ? NextResponse.json({ id: Number(params.id) }) : introuvable()
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const u = await dechiffrageUser()
  if (!u) return refus()
  const { count } = await prisma.noteSheet.deleteMany({ where: { id: Number(params.id) || 0, userId: u.userId } })
  return count ? NextResponse.json({ ok: true }) : introuvable()
}
