import { Pool, types } from 'pg';

// BIGINT/BIGSERIAL (OID 20) 默认被 node-pg 返回为字符串以防精度丢失；
// 本应用 id 不会超出 JS 安全整数范围，统一解析为 number 以匹配行类型。
types.setTypeParser(20, (v) => parseInt(v, 10));

let pool: Pool | undefined;

/** 单例连接池（连接串来自 DATABASE_URL）。 */
export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
  }
  return pool;
}

/** 执行参数化查询，返回行数组。 */
export async function query<T>(text: string, params?: unknown[]): Promise<T[]> {
  const res = await getPool().query(text, params as never[]);
  return res.rows as T[];
}
