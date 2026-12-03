// Where an entity's field stands, by the cards that carry it out (MI-89): worked out from them, never
// kept by hand. An entity's page shows it, and the Graph tab's contents of an entity (MI-142).
import { Anchor, Badge, Group, Text } from '@mantine/core';
import { columns, openCard } from './legacy.js';

const STANDING = { 'no card': ['No card', 'gray'], open: ['Open', 'blue'], done: ['Done', 'green'] };

/** A field's standing, and the cards that carry it out, each with its column: a card says so in its dialog. */
export function Standing({ field }) {
  const [label, color] = STANDING[field.standing] ?? STANDING['no card'];
  const column = (status) => columns().find((c) => c.id === status)?.label ?? status;
  return (
    <Group gap={8} mt={4} className="kb-field-standing" data-standing={field.standing ?? 'no card'}>
      <Badge size="xs" variant="light" color={color} radius="sm">
        {label}
      </Badge>
      {(field.cards ?? []).map((k) => (
        <Text key={k.key} size="xs" c="dimmed">
          <Anchor component="button" type="button" size="xs" onClick={() => openCard(k.key)}>
            {k.key}
          </Anchor>{' '}
          {column(k.status)}
        </Text>
      ))}
    </Group>
  );
}
