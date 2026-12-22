import fs from 'node:fs/promises';
import path from 'node:path';

export const SAMPLE_FILES = {
  'README.md': [
    '# Nerdvark sample notes',
    '',
    'This small folder is a safe place to try Nerdvark Connector and Nerdvark Hub.',
    'Ask: What is the launch date?',
    'Ask: Who owns the launch plan?',
    'Ask: What is the marketing budget?',
    ''
  ].join('\n'),
  'launch-plan.md': [
    '# Launch plan',
    '',
    'We decided the launch date is 14 March 2027.',
    'The launch owner is Priya. Sam checks the website and Ali packs the release notes.',
    'The marketing budget is 12,000. The backup date is 28 March 2027.',
    ''
  ].join('\n'),
  'travel-notes.txt': [
    'Trip notes for the team offsite',
    '',
    'The train leaves at 08:40 from Central Station on 2 April 2027.',
    'The hotel booking reference is NV-4821.',
    ''
  ].join('\n')
};

// Writes the sample plain-text files into a folder under baseDir and returns that folder path.
export async function createSampleFolder(baseDir, name = 'Nerdvark-Sample-Notes') {
  if (!baseDir || typeof baseDir !== 'string') throw new Error('Could not find a folder for the samples.');
  const folder = path.join(path.resolve(baseDir), name);
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  for (const [fileName, text] of Object.entries(SAMPLE_FILES)) {
    await fs.writeFile(path.join(folder, fileName), text, { encoding: 'utf8', mode: 0o600 });
  }
  return folder;
}
