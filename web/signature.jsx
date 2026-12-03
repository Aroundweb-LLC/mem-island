// Who made a change, and how: the icon beside a card, a comment, an ADR, a document or a
// review, and the card it opens on hover or on a click. It keeps apart what the board knows
// itself (the account, the channel, the credential) from what an agent says it is.
import { ActionIcon, Anchor, Box, Group, Popover, Text, UnstyledButton } from '@mantine/core';
import { IconFingerprint, IconRobot, IconShieldCheck } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { formatInstant } from './legacy.js';

const CHANNELS = { page: 'The board’s page', mcp: 'An agent, through MCP', cli: 'The command line (API)', owner: 'The board itself (an import)' };
const REPO = /^[\w.-]+\/[\w.-]+$/;
const SHA = /^[0-9a-f]{7,40}$/i;

/** The credential the board saw, in words. */
function credentialText(credential) {
  if (!credential) return '';
  if (credential.kind === 'token') return `The token “${credential.name}”`;
  if (credential.kind === 'oauth') return credential.name ? `${credential.name}, signed in through OAuth` : 'An app signed in through OAuth';
  if (credential.kind === 'session') return 'The board’s sign-in';
  return credential.kind;
}

const httpsUrl = (value) => {
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
};

/** A label and its value, as one row of the card; nothing when there is no value. */
function Row({ label, children }) {
  if (children === null || children === undefined || children === false || children === '') return null;
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function Section({ icon, title, note, children }) {
  return (
    <Box className="kb-sig-section">
      <Group gap={6} wrap="nowrap" mb={4}>
        {icon}
        <Text size="xs" fw={700} tt="uppercase" c="dimmed">
          {title}
        </Text>
      </Group>
      {note && (
        <Text size="xs" c="dimmed" mb={4}>
          {note}
        </Text>
      )}
      <dl className="kb-sig">{children}</dl>
    </Box>
  );
}

const link = (href, text) => (
  <Anchor href={href} target="_blank" rel="noopener noreferrer" size="xs">
    {text}
  </Anchor>
);

/**
 * What the signature says, in two parts: the board's own, then the agent's word; `more` above
 * them (a card's days, MI-67). Without a signature, `more` alone.
 */
export function SignatureDetails({ signed, label, more = null }) {
  if (!signed) {
    return (
      <Box className="kb-sig-card">
        <Text size="sm" fw={600} mb="xs">
          {label}
        </Text>
        {more}
      </Box>
    );
  }
  const { user, credential, agent } = signed;
  const who = [user?.name, user?.email].filter(Boolean).join(' · ');
  const repo = agent?.repo && REPO.test(agent.repo) ? agent.repo : null;
  const session = agent?.sessionUrl && httpsUrl(agent.sessionUrl);
  return (
    <Box className="kb-sig-card">
      <Group gap={6} wrap="nowrap" justify="space-between" mb="xs">
        <Text size="sm" fw={600}>
          {label}
        </Text>
        {signed.at && (
          <Text size="xs" c="dimmed">
            {formatInstant(signed.at)}
          </Text>
        )}
      </Group>
      {more}
      <Section icon={<IconShieldCheck size={14} color="var(--mantine-color-teal-6)" />} title="Known to the board">
        <Row label="Account">{who || 'Unknown'}</Row>
        <Row label="Through">{CHANNELS[signed.via] ?? signed.via}</Row>
        <Row label="Credential">{credentialText(credential)}</Row>
        {credential?.kind === 'oauth' && (
          <Row label="App">{httpsUrl(credential.uri ?? '') ? link(credential.uri, credential.uri.replace(/^https:\/\//, '')) : credential.client}</Row>
        )}
      </Section>
      {agent && (
        <Section
          icon={<IconRobot size={14} color="var(--mantine-color-violet-6)" />}
          title="As the agent says"
          note="Its own word: the board cannot check it."
        >
          <Row label="Harness">{[agent.harness, agent.version].filter(Boolean).join(' ')}</Row>
          <Row label="Model">{agent.model}</Row>
          <Row label="Session">
            {agent.session && (
              <>
                {agent.session}
                {session && <> · {link(session, 'open it')}</>}
              </>
            )}
          </Row>
          <Row label="Repository">{agent.repo && (repo ? link(`https://github.com/${repo}`, repo) : agent.repo)}</Row>
          <Row label="Branch">{agent.branch}</Row>
          <Row label="Commit">
            {agent.commit &&
              (repo && SHA.test(agent.commit) ? link(`https://github.com/${repo}/commit/${agent.commit}`, agent.commit.slice(0, 7)) : agent.commit)}
          </Row>
          <Row label="Runs on">{agent.runsOn}</Row>
        </Section>
      )}
      {!signed.signed && (
        <Text size="xs" c="dimmed" mt="xs">
          Made before the board signed its changes: it knows only the account and the channel.
        </Text>
      )}
    </Box>
  );
}

/**
 * The fingerprint beside something changed: hovering shows who changed it and how, and a click
 * keeps it open (for touch and the keyboard); a click outside or Escape closes it. On a row of
 * many (a comment, an opinion, a suggestion), `children` are the trigger instead, its time say,
 * so that the signature is there for whoever looks for it without a badge on every row (MI-50).
 */
export function Signature({ signed, label = 'Last change', children = null, more = null }) {
  const [opened, setOpened] = useState(false);
  const pinned = useRef(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!signed && !more) return children;
  const later = (open, ms) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpened(open), ms);
  };
  const hover = {
    onMouseEnter: () => !pinned.current && later(true, 150),
    onMouseLeave: () => !pinned.current && later(false, 200),
  };
  const agent = Boolean(signed?.agent);
  const pin = () => {
    clearTimeout(timer.current);
    pinned.current = !(pinned.current && opened);
    setOpened(pinned.current);
  };
  return (
    <Popover
      opened={opened}
      onDismiss={() => {
        pinned.current = false;
        setOpened(false);
      }}
      position="bottom-end"
      width={340}
      shadow="md"
      withArrow
    >
      <Popover.Target>
        {children ? (
          <UnstyledButton aria-label={`${label}: who and how`} className="kb-sign-quiet" onClick={pin} {...hover}>
            {children}
          </UnstyledButton>
        ) : (
          <ActionIcon size="sm" variant="subtle" color={agent ? 'violet' : 'gray'} aria-label={`${label}: who and how`} className="kb-flex-none" onClick={pin} {...hover}>
            <IconFingerprint size={15} />
          </ActionIcon>
        )}
      </Popover.Target>
      <Popover.Dropdown aria-label={label} {...hover}>
        <SignatureDetails signed={signed} label={label} more={more} />
      </Popover.Dropdown>
    </Popover>
  );
}
