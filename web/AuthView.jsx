import { Anchor, Box, Button, Divider, Group, Paper, PasswordInput, PinInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconBrandGithub } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { authCall, cloud, getToken, message, render, signedIn, signInWithGithub, signOut, startCloud, state, toast } from './legacy.js';

/**
 * Signing in, with Better Auth inside the app, on this origin: sign in, create an account, verify the
 * address with the code it was sent, choose a new password, and wait for the admin's approval.
 */
export function AuthView() {
  const auth = state.auth;
  const service = useService();
  const [busy, setBusy] = useState(false);
  const go = (view) => {
    auth.view = view;
    render();
  };
  const run = async (work) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch (err) {
      toast(message(err));
      if (err.message === 'EMAIL_NOT_VERIFIED') {
        auth.view = 'verify';
        await authCall('/email-otp/send-verification-otp', { email: auth.email, type: 'email-verification' }).catch(() => {});
        render();
      }
    } finally {
      setBusy(false);
    }
  };
  const props = { auth, busy, run, go, service };
  let view;
  if (auth.view === 'signup') view = <SignUp {...props} />;
  else if (auth.view === 'verify') view = <Verify {...props} />;
  else if (auth.view === 'forgot') view = <Forgot {...props} />;
  else if (auth.view === 'reset') view = <Reset {...props} />;
  else if (auth.view === 'pending') view = <Pending {...props} />;
  else view = <SignIn {...props} />;
  return (
    <Box className="kb-auth">
      <Paper withBorder radius="md" p="xl" className="kb-auth-card">
        {view}
      </Paper>
    </Box>
  );
}

/**
 * How a new account gets in (MI-76), for the forms' words: sign-up open or by invitation, and the
 * trial's days (GET /api/service). Null until it answers; by invitation where it does not.
 */
function useService() {
  const [service, setService] = useState(null);
  useEffect(() => {
    let gone = false;
    fetch('/api/service', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : {}))
      .catch(() => ({}))
      .then((answer) => !gone && setService(answer));
    return () => {
      gone = true;
    };
  }, []);
  return service;
}

const SHARED = 'Someone who shared a project with this address gets it once the address is verified.';

/** What the sign-up form says first: nothing until the service answers, then how an account gets in. */
function signUpIntro(service) {
  if (!service) return null;
  if (service.signup !== 'open') return `The admin approves new accounts. ${SHARED}`;
  // Without the billing (ADR-27, MI-144), no trial and no plan to choose.
  if (service.plans === false) return `A new account gets a workspace of its own. ${SHARED}`;
  const trial = Number.isInteger(service.trialDays) ? `a ${service.trialDays}-day trial` : 'a trial';
  return `A new account gets a workspace of its own on ${trial}, with no card asked; after it, the workspace is read only until you choose a plan. ${SHARED}`;
}

/** Whether this board signs people in with GitHub (MI-18): its GitHub App is set up (GET /api/health). */
function useGithubSignIn() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let gone = false;
    fetch('/api/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : {}))
      .then((health) => !gone && setOn(health.github === true))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);
  return on;
}

/** Sign in with GitHub, beside the email and password: one account a person, by its verified address. */
function GithubSignIn({ busy, run }) {
  if (!useGithubSignIn()) return null;
  return (
    <>
      <Divider label="or" labelPosition="center" />
      <Button variant="default" leftSection={<IconBrandGithub size={16} />} loading={busy} onClick={() => run(signInWithGithub)}>
        Continue with GitHub
      </Button>
    </>
  );
}

function Form({ title, intro, submit, busy, onSubmit, links, extra, children }) {
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <Stack gap="sm">
        <Title order={2} size="h3">
          {title}
        </Title>
        {intro && (
          <Text size="sm" c="dimmed">
            {intro}
          </Text>
        )}
        {children}
        <Button type="submit" loading={busy} mt={4}>
          {submit}
        </Button>
        {extra}
        {links && (
          <Group gap="md" justify="center">
            {links}
          </Group>
        )}
      </Stack>
    </form>
  );
}

const Link = ({ children, onClick }) => (
  <Anchor component="button" type="button" size="sm" onClick={onClick}>
    {children}
  </Anchor>
);

function Email({ auth }) {
  const [value, setValue] = useState(auth.email);
  return (
    <TextInput
      label="Email"
      type="email"
      autoComplete="username"
      required
      value={value}
      onChange={(e) => {
        setValue(e.currentTarget.value);
        auth.email = e.currentTarget.value.trim();
      }}
    />
  );
}

function Code({ value, onChange }) {
  return (
    <Box>
      <Text size="sm" fw={500} mb={4}>
        Code
      </Text>
      <PinInput length={6} type="number" oneTimeCode value={value} onChange={onChange} aria-label="Code" />
    </Box>
  );
}

function SignIn({ auth, busy, run, go }) {
  const [password, setPassword] = useState('');
  return (
    <Form
      title="Sign in"
      submit="Sign in"
      busy={busy}
      onSubmit={() =>
        run(async () => {
          await authCall('/sign-in/email', { email: auth.email, password });
          await signedIn();
        })
      }
      extra={<GithubSignIn busy={busy} run={run} />}
      links={
        <>
          <Link onClick={() => go('signup')}>Create an account</Link>
          <Link onClick={() => go('forgot')}>Forgot your password?</Link>
        </>
      }
    >
      <Email auth={auth} />
      <PasswordInput label="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
    </Form>
  );
}

function SignUp({ auth, busy, run, go, service }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  return (
    <Form
      title="Create an account"
      intro={signUpIntro(service)}
      submit="Create account"
      busy={busy}
      onSubmit={() =>
        run(async () => {
          if (password.length < 10) throw new Error('PASSWORD_TOO_SHORT');
          await authCall('/sign-up/email', { name: name.trim(), email: auth.email, password });
          if (await getToken(true)) return startCloud();
          go('verify');
        })
      }
      links={<Link onClick={() => go('signin')}>I have an account</Link>}
    >
      <TextInput label="Name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.currentTarget.value)} />
      <Email auth={auth} />
      <PasswordInput label="Password" description="At least 10 characters." autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
    </Form>
  );
}

function Verify({ auth, busy, run, go }) {
  const [code, setCode] = useState('');
  return (
    <Form
      title="Verify your email"
      intro={`Enter the code sent to ${auth.email || 'your address'}.`}
      submit="Verify"
      busy={busy}
      onSubmit={() =>
        run(async () => {
          await authCall('/email-otp/verify-email', { email: auth.email, otp: code.trim() });
          await signedIn();
        })
      }
      links={
        <>
          <Link
            onClick={() =>
              run(async () => {
                await authCall('/email-otp/send-verification-otp', { email: auth.email, type: 'email-verification' });
                toast('A new code is on its way.');
              })
            }
          >
            Send a new code
          </Link>
          <Link onClick={() => go('signin')}>Sign in</Link>
        </>
      }
    >
      <Code value={code} onChange={setCode} />
    </Form>
  );
}

function Forgot({ auth, busy, run, go }) {
  return (
    <Form
      title="Forgot your password?"
      intro="We send a code to your address; with it you choose a new password."
      submit="Send code"
      busy={busy}
      onSubmit={() =>
        run(async () => {
          await authCall('/email-otp/send-verification-otp', { email: auth.email, type: 'forget-password' });
          go('reset');
        })
      }
      links={<Link onClick={() => go('signin')}>Sign in</Link>}
    >
      <Email auth={auth} />
    </Form>
  );
}

function Reset({ auth, busy, run, go }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  return (
    <Form
      title="Choose a new password"
      intro={`Enter the code sent to ${auth.email}.`}
      submit="Save password"
      busy={busy}
      onSubmit={() =>
        run(async () => {
          if (password.length < 10) throw new Error('PASSWORD_TOO_SHORT');
          await authCall('/email-otp/reset-password', { email: auth.email, otp: code.trim(), password });
          toast('Password changed. Sign in with it.');
          go('signin');
        })
      }
      links={<Link onClick={() => go('signin')}>Sign in</Link>}
    >
      <Code value={code} onChange={setCode} />
      <PasswordInput label="New password" description="At least 10 characters." autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
    </Form>
  );
}

/** Signed in, but not yet verified or not yet approved by the admin. */
function Pending({ busy, run, service }) {
  const [code, setCode] = useState('');
  // With sign-up open nobody approves an account: a verified one is in (MI-76).
  const open = service?.signup === 'open';
  const user = cloud.session?.user;
  const email = user?.email ?? cloud.claims?.email;
  const verified = cloud.claims?.emailVerified !== false;
  return (
    <Form
      title={verified ? 'Waiting for approval' : 'Verify your email'}
      intro={
        verified
          ? `${user?.email ?? 'Your account'} waits for the admin to approve it. Your projects show here then.`
          : `Enter the code sent to ${email ?? 'your address'}${open ? '.' : '; the admin sees verified accounts only.'}`
      }
      submit={verified ? 'Check again' : 'Verify'}
      busy={busy}
      onSubmit={() =>
        run(async () => {
          if (!verified) await authCall('/email-otp/verify-email', { email, otp: code.trim() });
          await getToken(true);
          await startCloud();
          if (state.signedOut) toast(verified ? 'Not yet approved.' : open ? 'Verified.' : 'Verified. The admin can approve the account now.');
        })
      }
      links={
        <>
          {!verified && (
            <Link
              onClick={() =>
                run(async () => {
                  await authCall('/email-otp/send-verification-otp', { email, type: 'email-verification' });
                  toast('A code is on its way.');
                })
              }
            >
              Send a code
            </Link>
          )}
          <Link onClick={signOut}>Sign out</Link>
        </>
      }
    >
      {!verified && <Code value={code} onChange={setCode} />}
    </Form>
  );
}
