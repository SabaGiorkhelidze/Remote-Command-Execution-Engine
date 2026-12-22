import { DataSource } from 'typeorm';
import { CommandExecutionLog } from '../Entity/CommandExecutionLog';
import { User } from '../Entity/User';
import * as dotenv from 'dotenv';

dotenv.config();


export const AppDataSource = new DataSource({
    type: process.env.DB_TYPE as "postgres",
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    entities: [CommandExecutionLog, User],
    synchronize: true,
    logging: false,
});


