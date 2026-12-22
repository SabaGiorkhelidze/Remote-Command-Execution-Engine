import express from 'express';
import commandRouter from './modules/Command/command.route';
import gitRouter from './modules/git/git.route'
import dockerRouter from './modules/docker/docker.route';
import historyRouter from './modules/History/history.route';
import authRouter from './modules/Auth/auth.route';
import userRouter from './modules/User/user.route';
import serverRouter from './modules/Servers/server.route';

const app = express();

app.use(express.json());

app.use('/api/auth', authRouter);
app.use('/api/users', userRouter);
app.use('/api/servers', serverRouter);
app.use('/api/ssh', commandRouter);
app.use('/api/getCommandHistory', historyRouter);
app.use('/api/git', gitRouter)
app.use('/api/docker', dockerRouter)

export default app;