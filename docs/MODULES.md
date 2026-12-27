# Internal providers

Provider, Request and Registry live in crates/hexscope-core/src/modules.rs. Registration happens when constructing desktop state. The registry checks IDs and compatibility, supplies an Arc to a bounded worker, and exposes module metadata to the Modules screen. Providers receive an immutable document, typed cancellation state, bounded result limit and options. The host owns rule resources and the optional second comparison file.

Initialization is by constructors. A worker checks cancellation and document freshness before and after executing the provider. A document close invalidates dependent outputs and cancels work. Rust ownership releases transient results and drops cached rules on shutdown. No dynamic library ABI, external scripts, filesystem permissions or marketplace.

Built-in job providers cover search, metadata checksums, strings, section entropy, block entropy, disassembly, YARA and diff. Format parsing, export and bilingual learning currently have dedicated typed APIs. They are not separately registered as dynamic providers. Add a Rust implementation and tests for compatibility, limits, invalid input and cancellation before registering another provider.
