import 'reflect-metadata';
import { assertRequiredEnv } from './src/config/env';
import { createApp } from './src/app';
import { buildContainer } from './src/container';
import { AppDataSource } from './src/config/data-source';
import { resolveCorsOrigins } from './src/config/cors';

let corsOrigins: string[];
try {
  assertRequiredEnv();
  corsOrigins = resolveCorsOrigins();
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

AppDataSource.initialize()
  .then(() => {
    console.log('Data Source has been initialized!');
    const app = createApp(buildContainer(AppDataSource), { corsOrigins });
    const PORT = process.env.PORT;
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Error during Data Source initialization:', err);
    process.exit(1);
  });
