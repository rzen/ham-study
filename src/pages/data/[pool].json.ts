import type { APIRoute, GetStaticPaths } from 'astro';
import { availablePools, poolData } from '../../data';
import type { PoolId } from '../../lib/types';

export const getStaticPaths: GetStaticPaths = () =>
  availablePools.map((p) => ({ params: { pool: p.pool } }));

export const GET: APIRoute = ({ params }) =>
  new Response(JSON.stringify(poolData(params.pool as PoolId)), {
    headers: { 'Content-Type': 'application/json' },
  });
