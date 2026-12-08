## What a relational database is

Facts are kept in **tables**: every row is one thing (a visitor, a visit), every column one property. Tables refer to each other by key values, and a question in **SQL** describes the answer wanted; the database works out how to find it. Around that sits the machinery that makes a database trustworthy: **constraints** that refuse impossible data, **indexes** that make searching fast, **transactions** that keep many users from spoiling each other's work, and a **log** that makes committed changes survive a crash.

## What this simulator does faithfully

**SQL.** SELECT with expressions, WHERE, inner and left joins, GROUP BY with count, sum, avg, min and max, HAVING, ORDER BY, DISTINCT, LIMIT and OFFSET; INSERT, UPDATE, DELETE; CREATE and DROP TABLE and INDEX. NULL follows SQL's three-valued logic (`1 = NULL` is unknown, not false). Whole-number division truncates. Messages and table layout follow PostgreSQL and its psql terminal.

**Constraints.** PRIMARY KEY, UNIQUE, NOT NULL, DEFAULT and REFERENCES (foreign keys) are enforced on every change, with PostgreSQL's error texts.

**Indexes** are real B+trees: keys sorted in chained leaves, signpost keys above, nodes split when they overflow, all leaves at the same depth. Nodes hold at most 4 keys here so that the tree can be seen; real nodes are disk pages holding hundreds, which is why a real tree over a billion rows is still only 4 or 5 levels high. Primary keys and unique columns get an index automatically, as in real systems.

**The planner** chooses, for each table, between reading everything (*Seq Scan*) and an *Index Scan* when a condition compares an indexed column with a constant (=, IN, <, >, BETWEEN). Joins on equality use the inner table's index if there is one (*Nested Loop*), otherwise a *Hash Join*. `EXPLAIN ANALYZE` reports the rows actually read, and the picture shows exactly those rows.

**Transactions.** BEGIN, COMMIT, ROLLBACK; without BEGIN every statement is its own transaction. Isolation is *read committed*: a statement sees only committed data plus its own transaction's changes, so there are no dirty reads. A row being changed is locked until the transaction ends; a second writer waits, then works from the committed result (no lost update). Two transactions waiting for each other are a **deadlock**: it is detected and one is cancelled. After an error inside a transaction, PostgreSQL ignores further commands until ROLLBACK, and so does this simulator.

**Durability.** Every change is appended to a write-ahead log before it counts; a COMMIT record makes a transaction final. *Pull the plug* throws away everything in memory, restores the tables from the last checkpoint and replays the log: committed transactions are redone, the others ignored. A test checks that this always gives back exactly the committed state.

## What is simplified

- The planner follows rules and keeps no statistics, so it never estimates costs; a real planner might prefer a sequential scan when most rows match anyway. It does not use an index to sort, and LIMIT does not stop a scan early.
- No subqueries, views, UNION, window functions, ALTER TABLE, composite keys or multi-column indexes; a handful of functions only.
- Types are INTEGER, REAL or NUMERIC, TEXT, BOOLEAN and DATE (dates are compared as text in year-month-day form). avg() is shown with at most 4 decimals.
- One isolation level. There is no multi-version history beyond "committed" and "pending", so REPEATABLE READ and SERIALIZABLE are not modelled.
- CREATE, DROP and CHECKPOINT cannot run inside a transaction here (PostgreSQL allows transactional DDL) and take a checkpoint at once.
- Deleting from an index rebuilds an emptied leaf's tree instead of the textbook borrow-and-merge.
- The log lists logical changes to rows. A real log records changes to disk pages and is flushed in groups; a real deadlock check runs after a one-second wait.
- `\dt` shows a row count where psql shows the owner.

## Sources

- E. F. Codd, "A relational model of data for large shared data banks", *Communications of the ACM* 13 (6), 1970.
- R. Bayer, E. McCreight, "Organization and maintenance of large ordered indexes", *Acta Informatica* 1, 1972; D. Comer, "The ubiquitous B-tree", *ACM Computing Surveys* 11 (2), 1979.
- J. Gray, A. Reuter, *Transaction Processing: Concepts and Techniques*, Morgan Kaufmann, 1993.
- C. Mohan et al., "ARIES: a transaction recovery method supporting fine-granularity locking and partial rollbacks using write-ahead logging", *ACM Transactions on Database Systems* 17 (1), 1992.
- H. Berenson et al., "A critique of ANSI SQL isolation levels", SIGMOD 1995.
- PostgreSQL documentation, postgresql.org/docs: "Using EXPLAIN", "Transaction Isolation", "Explicit Locking" (deadlocks), "Reliability and the Write-Ahead Log", "Constraints".
- A. Silberschatz, H. F. Korth, S. Sudarshan, *Database System Concepts*, 7th ed., McGraw-Hill, 2019.
