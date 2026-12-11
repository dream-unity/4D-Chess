import {chooseMove} from './ai.js';
self.onmessage = ({data}) => {
  const {id, state, level} = data;
  try {
    const result = chooseMove(state, {level});
    self.postMessage({id, type: 'result', ...result});
  } catch (error) {
    self.postMessage({id, type: 'error', message: error instanceof Error ? error.message : 'The opponent could not finish this move.'});
  }
};
