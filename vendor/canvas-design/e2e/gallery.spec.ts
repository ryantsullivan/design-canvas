import { test } from '@playwright/test';
import { PATTERNS } from '../gallery/patterns';
import { defineAxeCheck, definePatternScreenshots } from './harness';

definePatternScreenshots(test, { patterns: PATTERNS });
defineAxeCheck(test);
