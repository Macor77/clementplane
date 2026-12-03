import { createContext, useContext } from 'react';
export const TrainerWorkspaceContext = createContext(null);
export const useTrainerWorkspace = () => useContext(TrainerWorkspaceContext);
