import type { FastifyInstance } from 'fastify';
import * as interviews from '../services/interviews.js';
import { addToCalendar, pushDelete, pushUpdate } from '../services/calendar.js';

/** Calendar sync never blocks a change in Cointerview: if Google fails, the change stands and the error is returned. */
async function calendarStep(step: () => Promise<void>): Promise<string | undefined> {
  try {
    await step();
    return undefined;
  } catch (err) {
    return `Saved here, but Google Calendar wasn't updated: ${(err as Error).message}`;
  }
}

export async function interviewRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { from?: string; to?: string } }>('/interviews', async (req) => ({
    interviews: await interviews.listInterviews(req.userId, { from: req.query.from, to: req.query.to }),
  }));

  // calendar: 'ADD' also creates the event in the user's Google Calendar (if connected).
  app.post<{ Body: interviews.InterviewInput & { calendar?: 'ADD' | 'SKIP' } }>('/interviews', async (req, reply) => {
    const created = await interviews.createInterview(req.userId, req.body);
    const calendarError = req.body.calendar === 'ADD' ? await calendarStep(() => addToCalendar(req.userId, created.id)) : undefined;
    reply.code(201);
    return { ...(await interviews.getInterview(req.userId, created.id)), calendarError };
  });

  app.patch<{ Params: { id: string }; Body: interviews.InterviewInput }>('/interviews/:id', async (req) => {
    const updated = await interviews.updateInterview(req.userId, req.params.id, req.body);
    const calendarError = updated.calendarState === 'LINKED' ? await calendarStep(() => pushUpdate(req.userId, updated.id)) : undefined;
    return { ...updated, calendarError };
  });

  app.delete<{ Params: { id: string } }>('/interviews/:id', async (req) => {
    const current = await interviews.getInterview(req.userId, req.params.id);
    const calendarError = current.calendarState !== 'NOT_LINKED' ? await calendarStep(() => pushDelete(req.userId, current.id)) : undefined;
    await interviews.deleteInterview(req.userId, req.params.id);
    return { ok: true, calendarError };
  });
}
