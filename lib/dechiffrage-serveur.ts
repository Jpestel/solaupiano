import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { hasModuleAccess } from '@/lib/module-access'
import { TITRE_MAX, lireReleve, type Releve } from '@/lib/dechiffrage'

/** Utilisateur autorisé à se servir de l'outil « Noms des notes », ou null. */
export async function dechiffrageUser(): Promise<{ userId: number } | null> {
  const session = await getServerSession(authOptions)
  if (!session) return null
  const userId = Number(session.user.id)
  if (session.user.siteRole === 'ADMIN' || await hasModuleAccess(userId, 'tool_dechiffrage')) return { userId }
  return null
}

/** Titre et relevé envoyés par la page, vérifiés. */
export async function lireEnvoi(req: Request): Promise<{ title: string; content: Releve } | { erreur: string }> {
  const corps = await req.json().catch(() => null)
  const title = typeof corps?.title === 'string' ? corps.title.trim() : ''
  if (!title) return { erreur: 'Donnez un titre pour enregistrer.' }
  if (title.length > TITRE_MAX) return { erreur: `Le titre est limité à ${TITRE_MAX} caractères.` }
  const content = lireReleve(corps.content)
  if (!content) return { erreur: 'Ce relevé ne peut pas être enregistré.' }
  return { title, content }
}
