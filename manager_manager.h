#ifndef MEMORY_MANAGER_H
#define MEMORY_MANAGER_H

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <math.h>

// Max length for a process ID string
#define MAX_ID_LEN 16 
// Max number of processes supported for simplicity
#define MAX_PROCESSES 10 
// Max number of frames (4MB / 1KB = 4096 max)
#define MAX_FRAMES 4096 
// Max number of queue steps to look ahead for Optimal
#define MAX_QUEUE_SIZE 30 

// --- 1. Frame Structure (What goes into physical memory) ---
typedef struct {
    char processId[MAX_ID_LEN]; // ID of the process owning this frame
    int pageId;                 // Page index of the process
    long long loadTime;         // Timestamp when the page was loaded (for FIFO)
    long long lastAccessTime;   // Timestamp of last access (for LRU)
} FrameData;

// --- 2. Process Metadata Structure (Process Control Block) ---
typedef struct {
    char processId[MAX_ID_LEN];
    int pageCount;              // Total pages required by the process
    int* pageTable;             // Array of size pageCount. Stores Frame Index, or -1 if not in memory.
    int pageFaults;
    int hits;
} Process;

// --- 3. Main Memory Manager Structure (The OS Kernel) ---
typedef struct {
    int totalFrames;
    int frameSizeKB;
    FrameData memory[MAX_FRAMES]; // Physical memory array
    
    Process processes[MAX_PROCESSES]; // List of loaded processes
    int processCount;                 // Current number of loaded processes
    
} MemoryManager;

// --- Function Prototypes ---

// Manager control
void MM_init(MemoryManager* manager, int totalMemoryKB, int frameSizeKB);
void MM_reset(MemoryManager* manager);

// Process loading
int MM_loadProcess(MemoryManager* manager, const char* processId, int fileSizeKB);
int MM_allocateInitial(MemoryManager* manager, const char* processId);

// Core simulation
int MM_simulateAccess(MemoryManager* manager, const char* processId, int pageId, const char* algorithm, const int* queue, int startIndex);

// Replacement algorithms
int MM_findFIFOVictim(MemoryManager* manager);
int MM_findLRUVictim(MemoryManager* manager);
int MM_findOptimalVictim(MemoryManager* manager, const int* queue, int startIndex);

#endif // MEMORY_MANAGER_H