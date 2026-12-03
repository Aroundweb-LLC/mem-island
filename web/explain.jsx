// Fewer words on the page (MI-50): what a page is, behind a ? beside its title, and every
// "Settings → X" a link to that tab.
import { ActionIcon, Anchor, Group, Popover, Text, Title } from '@mantine/core';
import { IconHelp } from '@tabler/icons-react';
import { go } from './route.js';

// The project's settings, by the names the page gives their tabs.
const SETTINGS = { General: 'general', Tags: 'tags', Columns: 'columns', Members: 'members', GitHub: 'github', Agents: 'agents', Deleted: 'deleted' };
const NAMED = /(Settings → (?:General|Tags|Columns|Members|GitHub|Agents|Deleted))/;
const projectInAddress = () => {
  try {
    return decodeURIComponent(location.hash.slice(1).split('/')[0]);
  } catch {
    return '';
  }
};

/** "Settings → X", a link to that tab of the open project's settings. */
export function SettingsLink({ to }) {
  return (
    <Anchor component="button" type="button" inherit className="kb-settings-link" onClick={() => go(projectInAddress(), 'settings', SETTINGS[to])}>
      Settings → {to}
    </Anchor>
  );
}

/** A text with each "Settings → X" in it a link to that tab; a text without one as it is. */
export function linked(text) {
  if (typeof text !== 'string' || !NAMED.test(text)) return text;
  return text.split(NAMED).map((part, i) => (i % 2 ? <SettingsLink key={i} to={part.slice('Settings → '.length)} /> : part));
}

/** What something is, behind a ? beside its title: read when wanted, not always. */
export function Explain({ children, label = 'What this is' }) {
  return (
    <Popover width={380} position="bottom-start" withinPortal shadow="md">
      <Popover.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" radius="xl" aria-label={label} title={label} className="kb-explain">
          <IconHelp size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Text size="sm">{children}</Text>
      </Popover.Dropdown>
    </Popover>
  );
}

/** A page's title, with what the page is behind its ?. */
export function PageTitle({ children, explain }) {
  return (
    <Group gap={6} wrap="nowrap" align="center">
      <Title order={1} className="kb-title">
        {children}
      </Title>
      {explain && <Explain label={`What ${typeof children === 'string' ? children : 'this page'} is`}>{explain}</Explain>}
    </Group>
  );
}
