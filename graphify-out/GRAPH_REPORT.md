# Graph Report - Thanos  (2026-12-19)

## Corpus Check
- 107 files · ~61,469 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 10 file(s) not represented in the graph (top: .glb 6, (none) 2, .example 1)

## Summary
- 1027 nodes · 3031 edges · 54 communities (36 shown, 18 thin omitted)
- Extraction: 90% EXTRACTED · 10% INFERRED · 0% AMBIGUOUS · INFERRED: 302 edges (avg confidence: 0.93)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- App.tsx
- ModelRegistryService
- get_db_connection
- AtelierCollectionStage.tsx
- OrchestrationEngine
- ChamberVault.tsx
- ProviderId
- socketAnchors.ts
- GauntletStage.tsx
- chat.py
- buildGauntlet.ts
- test_phase6_config_seeder_and_secrets.py
- build_stones.py
- engine.py
- test_phase4_orchestration.py
- steps
- thanos.ts
- FailoverManager
- compilerOptions
- middleware.py
- dependencies
- StoneId
- chamberLayout.ts
- test_phase4_orchestration.py
- test_phase4_orchestration.py
- get_db_connection
- seeder.py
- Project THANOS
- TaskRouter
- devDependencies
- test_9_circuit_breaker_open_half_open_and_recovery
- services
- config.py
- package.json
- ActiveExecutionRegistry
- health.py
- Settings
- seed_models_endpoint
- vite.config.ts
- vercel.json
- scripts
- ThreeErrorBoundary
- Project THANOS 3D Asset Specification
- @testing-library/jest-dom

## God Nodes (most connected - your core abstractions)
1. `ProviderId` - 75 edges
2. `StoneId` - 54 edges
3. `OrchestrationEngine` - 41 edges
4. `BaseProvider` - 41 edges
5. `ProviderConfigManager` - 40 edges
6. `get_db_connection()` - 37 edges
7. `ModelRegistryService` - 37 edges
8. `ResolvedProviderConfig` - 33 edges
9. `InfinityStone` - 33 edges
10. `ProviderExecutionError` - 27 edges

## Surprising Connections (you probably didn't know these)
- `3D Asset Pipeline` --references--> `computeSocketGemFit()`  [INFERRED]
  README.md → frontend/src/three/gauntlet/socketAnchors.ts
- `Current Project Status` --references--> `CapabilityDetector`  [INFERRED]
  README.md → backend/app/orchestration/capability_detector.py
- `Current Project Status` --references--> `CircuitBreakerManager`  [INFERRED]
  README.md → backend/app/orchestration/circuit_breaker.py
- `Current Project Status` --references--> `TaskRouter`  [INFERRED]
  README.md → backend/app/orchestration/task_router.py
- `Current Project Status` --references--> `FailoverManager`  [INFERRED]
  README.md → backend/app/orchestration/failover_manager.py

## Import Cycles
- None detected.

## Communities (54 total, 18 thin omitted)

### Community 0 - "App.tsx"
Cohesion: 0.07
Nodes (64): App(), encodeAttachment(), INITIAL_TELEMETRY, ProviderDrawer, ChatThread(), ChatThreadProps, FallbackCopy, MessageCard (+56 more)

### Community 1 - "ModelRegistryService"
Cohesion: 0.14
Nodes (11): create_model(), get_model(), list_models(), update_model(), ModelRegistryService, AvailabilityStatus, ModelCreateRequest, ModelEntry (+3 more)

### Community 2 - "get_db_connection"
Cohesion: 0.11
Nodes (12): create_conversation(), delete_conversation(), get_conversation(), list_conversations(), update_conversation(), ConversationNotFoundError, ConversationService, ConversationCreateRequest (+4 more)

### Community 3 - "AtelierCollectionStage.tsx"
Cohesion: 0.26
Nodes (9): AtelierCollectionStage(), HeroGauntletScene(), INSPECT_ANGLE_PRESETS, MountedStoneInHeroSocket(), ViewErrorBoundary, BuiltProceduralGauntlet, GauntletMesh(), GauntletMeshProps (+1 more)

### Community 4 - "OrchestrationEngine"
Cohesion: 0.16
Nodes (14): OrchestrationEngine, on_chunk(), on_fb_event(), on_stage_event(), ChatMessagePayload, CapabilityCategory, ChatExecuteRequest, ChatExecuteResponse (+6 more)

### Community 5 - "ChamberVault.tsx"
Cohesion: 0.11
Nodes (38): getChamberTransform(), getExecutionAltarPose(), ChamberStoneScene(), ChamberCrystal(), ChamberVault(), CosmicSpecimenChamber(), CRYSTAL_FLOAT_PHASE, CosmicAtelierCanvas() (+30 more)

### Community 6 - "ProviderId"
Cohesion: 0.05
Nodes (26): get_health_details(), trigger_health_check(), fetch_provider_catalog(), list_providers(), test_provider_connection(), update_provider_settings(), HealthDetailsResponse, HealthMonitorService (+18 more)

### Community 7 - "socketAnchors.ts"
Cohesion: 0.15
Nodes (21): Active 3D Assets, cancelExecutionPlacement(), completeStoneFlight(), ExecutionPlacementState, INITIAL_EXECUTION_PLACEMENT, isActiveExecutionStage(), skipExecutionPlacement(), startExecutionPlacement() (+13 more)

### Community 8 - "GauntletStage.tsx"
Cohesion: 0.16
Nodes (23): AtelierCollectionStage, ChatWorkbench(), ExecutionView(), RackColumn(), RackColumnProps, StoneAlcoveCard(), StoneAlcoveCardProps, StoneDetailPanelProps (+15 more)

### Community 9 - "chat.py"
Cohesion: 0.11
Nodes (11): execute_chat(), get_execution_logs(), get_orchestration_engine(), stop_execution(), stream_chat(), event_generator(), websocket_chat(), get_active_executions() (+3 more)

### Community 10 - "buildGauntlet.ts"
Cohesion: 0.10
Nodes (33): buildArticulatedFinger(), buildArticulatedThumb(), buildPalmAssembly(), buildProceduralGauntlet(), buildSocketAssembly(), buildWristAssembly(), createContourPoints(), createContourRingShape() (+25 more)

### Community 11 - "test_phase6_config_seeder_and_secrets.py"
Cohesion: 0.15
Nodes (6): infer_capabilities_from_discovered(), test_health_version_matches_single_app_version_source(), test_idempotent_seeder_respects_dry_run_and_never_overwrites_user_models(), list_models(), test_connection(), test_mock_openai_compatible_server_end_to_end_stream_and_masked_provider_save()

### Community 12 - "build_stones.py"
Cohesion: 0.13
Nodes (10): build_stone(), clamp(), gem_geometry(), main(), mesh_data(), normalise_profile(), pad4_spaces(), profile() (+2 more)

### Community 13 - "engine.py"
Cohesion: 0.15
Nodes (5): CircuitBreakerManager, AllCandidatesFailedError, PartialStreamInterruptedError, ProviderErrorKind, FallbackEvent

### Community 14 - "test_phase4_orchestration.py"
Cohesion: 0.06
Nodes (29): KeyEncryptionService, SecretDecryptionError, SecretKeyNotConfiguredError, DuplicateExecutionError, configured_client(), test_aes_gcm_encryption_roundtrip_and_strict_key_policy(), test_model_registry_crud_and_multi_stone_assignments(), test_provider_configuration_never_marks_connected_without_test_and_masks_secret() (+21 more)

### Community 15 - "steps"
Cohesion: 0.10
Nodes (19): jobs, verify, name, branches, branches, name, run, uses (+11 more)

### Community 16 - "thanos.ts"
Cohesion: 0.11
Nodes (20): MOCK_CONV_DETAIL, MOCK_CONVERSATIONS, MOCK_MODELS, MOCK_PROVIDERS, STONES_BASELINE, GAUNTLET_GLB_PATH, GAUNTLET_RIG_NODES, SocketAnchorSpec (+12 more)

### Community 17 - "FailoverManager"
Cohesion: 0.18
Nodes (10): run_one(), ExecutionCancelledError, FailoverExecutionResult, FailoverManager, ParallelModelOutput, SynthesisResult, RoutedCandidate, ChatCompletionRequest (+2 more)

### Community 18 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+10 more)

### Community 20 - "dependencies"
Cohesion: 0.12
Nodes (16): dependencies, framer-motion@^11.15.0, gsap@^3.12.7, highlight.js@^11.13.0, lucide-react@^0.468.0, react@^18.3.1, react-dom@^18.3.1, @react-three/drei@^9.122.0 (+8 more)

### Community 21 - "StoneId"
Cohesion: 0.18
Nodes (18): ChatWorkbenchProps, AtelierCollectionStage, CosmicAtelierCanvas, DEFAULT_ASSETS, GauntletStage(), GauntletStageProps, STAGE_LABEL, AtelierCameraMode (+10 more)

### Community 22 - "chamberLayout.ts"
Cohesion: 0.17
Nodes (16): AtelierCameraController(), AtelierCameraControllerProps, CameraTargetPose, ChamberLayoutMode, ChamberTransform, GAUNTLET_ALTAR_POSITION, GAUNTLET_ALTAR_ROTATION, GAUNTLET_ALTAR_SCALE (+8 more)

### Community 23 - "test_phase4_orchestration.py"
Cohesion: 0.13
Nodes (7): get_settings(), _ensure_columns(), init_database(), create_app(), lifespan(), test_database_initialization(), test_health_and_stones_endpoints()

### Community 24 - "test_phase4_orchestration.py"
Cohesion: 0.20
Nodes (7): CapabilityDetector, ResponseSynthesizer, IncompatibleModelError, AttachmentInput, test_12b_synthesizer_fallback_when_synthesis_llm_fails(), test_1_and_2_capability_detector_single_and_multi_stone(), test_3_and_4_manual_routing_and_unsupported_model_rejection()

### Community 25 - "get_db_connection"
Cohesion: 0.14
Nodes (4): delete_model(), get_db_connection(), clean_display_name(), ModelNotFoundError

### Community 26 - "seeder.py"
Cohesion: 0.18
Nodes (7): main(), _run_cli(), seed_models_from_configured_providers(), seed_models_from_file(), SeedSummary, _select_catalog_candidates(), ModelAlreadyExistsError

### Community 27 - "Project THANOS"
Cohesion: 0.15
Nodes (12): 1. Environment Variables, 2. Backend Setup & Run, 3. Seeding Models (Idempotent), 3D Asset Pipeline, 4. Frontend Setup & Run, Architecture Overview, Backend (`backend/app`), Deployment Configuration & Known Limitations (+4 more)

### Community 28 - "TaskRouter"
Cohesion: 0.31
Nodes (4): CapabilityAnalysisResult, NoCompatibleModelError, RoutingPlan, TaskRouter

### Community 29 - "devDependencies"
Cohesion: 0.14
Nodes (14): devDependencies, jsdom@^25.0.1, @testing-library/react@^16.1.0, @types/react@^18.3.18, @types/react-dom@^18.3.5, @types/three@^0.169.0, typescript@^5.7.2, vitest@^2.1.8 (+6 more)

### Community 31 - "services"
Cohesion: 0.15
Nodes (12): key, sync, value, services, dockerContext, dockerfilePath, envVars, healthCheckPath (+4 more)

### Community 33 - "package.json"
Cohesion: 0.22
Nodes (8): react-markdown@^10.1.0, tailwindcss@^4.0.0, name, private, type, version, react-markdown, tailwindcss

### Community 35 - "health.py"
Cohesion: 0.14
Nodes (5): health_check(), list_stones(), InfinityStone, HealthResponse, ProviderStatusSummary

### Community 36 - "Settings"
Cohesion: 0.17
Nodes (3): Settings, test_secret_masking(), test_settings_supports_canonical_and_legacy_env_aliases()

### Community 38 - "vite.config.ts"
Cohesion: 0.29
Nodes (6): @tailwindcss/vite@^4.0.0, vite@^6.0.6, @vitejs/plugin-react@^4.3.4, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 39 - "vercel.json"
Cohesion: 0.29
Nodes (6): buildCommand, framework, installCommand, outputDirectory, rewrites, $schema

### Community 40 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, build:stones, dev, preview, test

## Knowledge Gaps
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Project THANOS` connect `Project THANOS` to `FailoverManager`?**
  _High betweenness centrality (0.445) - this node is a cross-community bridge._
- **Are the 30 inferred relationships involving `ProviderId` (e.g. with `list_models()` and `trigger_health_check()`) actually correct?**
  _`ProviderId` has 30 INFERRED edges - model-reasoned connections that need verification._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06812291743798593 - nodes in this community are weakly interconnected._
- **Why does `Current Project Status` connect `FailoverManager` to `test_phase4_orchestration.py`, `Project THANOS`, `TaskRouter`, `engine.py`?**
  _High betweenness centrality (0.435) - this node is a cross-community bridge._
- **Are the 28 inferred relationships involving `OrchestrationEngine` (e.g. with `ConversationService` and `CapabilityDetector`) actually correct?**
  _`OrchestrationEngine` has 28 INFERRED edges - model-reasoned connections that need verification._
- **Should `ModelRegistryService` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._
- **Why does `computeSocketGemFit()` connect `AtelierCollectionStage.tsx` to `Project THANOS`, `ChamberVault.tsx`, `socketAnchors.ts`?**
  _High betweenness centrality (0.428) - this node is a cross-community bridge._