import 'server-only';
import { getCurrentUser } from '@/lib/auth/server';
import { isSiteAdmin } from '@/lib/auth/admin';
import { DeliveryError } from './model';

/** Any signed-in user with an account email can deliver raw vocal/melody stems (daily quota enforced in storage). */
export async function requireDeliverySender() {
  const user = await getCurrentUser();
  if (!user?.email) throw new DeliveryError('Inicia sesión para enviar tus melodías o voces a RG Drive.', 401);
  return user;
}
export async function requireDeliveryAdmin() {
  const user = await getCurrentUser();
  if (!user || !isSiteAdmin(user)) throw new DeliveryError('Acceso reservado al administrador.', 403);
  return user;
}
