// What the page shows in place of a part that failed to draw (MI-161), never a blank page: a part
// of a newer version than this page (its chunk is gone after a deploy), or any other error, each
// with Refresh. And the banner that says a newer version is out, which the version check and a
// failed chunk both raise.
import { Alert, Button, Center, Group, Stack, Text } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { Component } from 'react';
import { isChunkError, markNewVersion, useNewVersion } from './version.js';

const refresh = () => location.reload();

const RefreshButton = ({ size = 'xs' }) => (
  <Button size={size} variant="light" leftSection={<IconRefresh size={15} />} onClick={refresh}>
    Refresh
  </Button>
);

/** The banner above every page while a newer version is out. */
export function NewVersion() {
  const newer = useNewVersion();
  if (!newer) return null;
  return (
    <Alert className="kb-new-version" color="blue" variant="light" role="status">
      <Group justify="space-between" gap="sm" wrap="nowrap">
        <Text size="sm">A new version of Mem-Island is out. Refresh to load it.</Text>
        <RefreshButton />
      </Group>
    </Alert>
  );
}

/**
 * Catches what fails to draw beneath it. `resetKey` changes with the page: another page is drawn
 * afresh. `compact` for a part of a page (an editor in a card's dialog) rather than a page.
 */
export class Recover extends Component {
  state = { error: null, key: undefined };

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.key) return { error: null, key: props.resetKey };
    return null;
  }

  componentDidCatch(error) {
    if (isChunkError(error)) markNewVersion();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    const said = chunk ? 'This part of Mem-Island comes with its new version: refresh to open it.' : 'Something went wrong here. Refresh the page to try again.';
    if (this.props.compact) {
      return (
        <Group gap="sm" py="xs" className="kb-recover">
          <Text size="sm" c="dimmed">
            {said}
          </Text>
          <RefreshButton />
        </Group>
      );
    }
    return (
      <Center py={80} className="kb-recover">
        <Stack align="center" gap="sm">
          <Text fw={600}>{chunk ? 'A new version of Mem-Island is out' : 'Something went wrong'}</Text>
          <Text size="sm" c="dimmed" className="kb-recover-said">
            {said}
          </Text>
          <RefreshButton size="sm" />
        </Stack>
      </Center>
    );
  }
}
