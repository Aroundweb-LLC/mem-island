import { Box, Text } from '@mantine/core';
import { Schedule } from '@mantine/schedule';
import dayjs from 'dayjs';
import { useState } from 'react';
import { openCard, tagOf } from './legacy.js';
import { tagColor, useBoardState } from './store.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// All day, to the start of the day after (the end is not part of the event).
const dayAfter = (day) => `${dayjs(day).add(1, 'day').format('YYYY-MM-DD')} 00:00:00`;

/**
 * The done cards, each from the day it started to the day it was done: how long it took (a card
 * from before the board kept the day it started shows from the day it was made). Then the open
 * cards on the day they are due: red when late, orange when not.
 */
function cardEvents(cards) {
  const today = dayjs().format('YYYY-MM-DD');
  const done = cards
    .filter((c) => c.status === 'done' && DAY.test(c.done))
    .map((c) => {
      const from = [c.started, c.created].find((day) => DAY.test(day ?? '') && day <= c.done) ?? c.done;
      const tag = tagOf(c.tag);
      return { id: c.key, title: `${c.key} ${c.title}`, start: `${from} 00:00:00`, end: dayAfter(c.done), color: tag ? tagColor(tag.color) : 'blue' };
    });
  const due = cards
    .filter((c) => c.status !== 'done' && DAY.test(c.due ?? ''))
    .map((c) => ({ id: c.key, title: `${c.key} ${c.title} · due`, start: `${c.due} 00:00:00`, end: dayAfter(c.due), color: c.due < today ? 'red' : 'orange' }));
  return [...done, ...due];
}

/** The Calendar of Tasks: the done cards and the due ones, each opening its card. */
export function ScheduleView() {
  const state = useBoardState();
  const [date, setDate] = useState(() => dayjs().format('YYYY-MM-DD'));
  const [view, setView] = useState('month');
  const events = cardEvents(state.cards);
  return (
    <>
      <Text size="xs" c="dimmed" mb="sm">
        The done cards, from the day each left To do to the day it was done, and the open ones on the day they are due.
      </Text>
      <Box className="kb-schedule">
        <Schedule
          date={date}
          onDateChange={setDate}
          view={view}
          onViewChange={setView}
          events={events}
          onEventClick={(event) => openCard(String(event.id))}
          monthViewProps={{ maxEventsPerDay: 4 }}
          layout="responsive"
          withAgenda
          radius="md"
        />
      </Box>
    </>
  );
}
