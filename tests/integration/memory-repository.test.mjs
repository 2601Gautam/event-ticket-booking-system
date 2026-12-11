import test from 'node:test'
import { MemoryStore } from '../../src/infrastructure/memory-store.ts'
import { repositoryContract } from '../contracts/repository.mjs'

test('memory satisfies the shared repository contract', () => repositoryContract(new MemoryStore()))
