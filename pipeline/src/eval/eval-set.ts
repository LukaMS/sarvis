// A gold set that lives in its own file: `eval <name>` finds it in EVAL_SETS (P7.33). The older sets are
// still branches of cli.ts.
import type { ServiceClient } from '../db/client.ts';
import type { CommandOptions, JobSetup } from '../jobs/job.ts';
import type { Logger } from '../log.ts';

export interface EvalContext extends JobSetup {
  /** The target project's client. A function, so a set that only reads files needs no environment. */
  db: () => ServiceClient;
  log: Logger;
}

export interface EvalSet {
  /** The `<name>` of `eval <name>`, and of `docs/catalog/gold/<name>.csv` when it has its own file. */
  name: string;
  /** The set's own command-line options. */
  options: CommandOptions;
  /** Returns the report to print. */
  run(ctx: EvalContext): Promise<string>;
}
