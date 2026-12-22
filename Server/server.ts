import 'reflect-metadata';
import { assertRequiredEnv } from './src/config/env';
import app from './src/app';
import { AppDataSource } from './src/config/data-source';

try {
  assertRequiredEnv();
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

AppDataSource.initialize()
  .then(() => {
    console.log('Data Source has been initialized!');
    const PORT = process.env.PORT;
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Error during Data Source initialization:', err);
  });
