// The migrate CLI (finish run, task 5): one command, rollback is one batch, and rollback-all is guarded.
import { parseArgs, assertRollbackAllAllowed, MigrateRefusedError, COMMANDS } from '../../scripts/migrate.js';

describe('migrate arguments', () => {
  it('defaults to latest and accepts each command', () => {
    expect(parseArgs([])).toEqual({ command: 'latest', yes: false });
    for (const command of COMMANDS) expect(parseArgs([command]).command).toBe(command);
    expect(parseArgs(['rollback-all', '--yes'])).toEqual({ command: 'rollback-all', yes: true });
    expect(parseArgs(['--yes', 'rollback-all'])).toEqual({ command: 'rollback-all', yes: true });
  });

  it.each([[['down']], [['rollback', 'latest']], [['rollback', '--force']], [['--all']], [['ROLLBACK']]])(
    'refuses %j instead of guessing',
    (args) => {
      expect(() => parseArgs(args)).toThrow(MigrateRefusedError);
    },
  );
});

describe('rollback-all guard', () => {
  it('needs --yes', () => {
    expect(() => assertRollbackAllAllowed({})).toThrow(/--yes/);
    expect(() => assertRollbackAllAllowed({ yes: false, nodeEnv: 'development' })).toThrow(
      MigrateRefusedError,
    );
    expect(() => assertRollbackAllAllowed({ yes: true, nodeEnv: 'development' })).not.toThrow();
    expect(() => assertRollbackAllAllowed({ yes: true })).not.toThrow();
  });

  it('always refuses under NODE_ENV=production', () => {
    expect(() => assertRollbackAllAllowed({ yes: true, nodeEnv: 'production' })).toThrow(/production/);
    expect(() => assertRollbackAllAllowed({ yes: false, nodeEnv: 'production' })).toThrow(/production/);
  });
});
