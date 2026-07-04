// vitest 启动时加载 .env.local，使集成测试能读到 DATABASE_URL 等本地配置。
import { config } from 'dotenv';

config({ path: '.env.local' });
