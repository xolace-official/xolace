package expo.modules.chatpush

import android.content.Context
import android.os.Build
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequest
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf

private const val LINE = "chat-replies"
private const val KEY = "clientId"

/**
 * Sends one reply, after those before it. Android keeps the job if it stops the app, and runs it again,
 * maybe much later: `ReplyDesk` says what still goes out then. The job knows the reply's key and no more.
 */
internal class ReplyWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
  override fun doWork(): Result {
    val clientId = inputData.getString(KEY)
    try {
      if (clientId != null) {
        ChatPush.desk(applicationContext).send(clientId, isAgain = runAttemptCount > 0) { isStopped }
      }
    } catch (_: Throwable) {
      // The reply is still on the shelf, for the app.
    }
    // Never "failed", as one that throws is too: it would take those that wait with it.
    return Result.success()
  }

  companion object {
    /** Off the main thread. */
    fun start(context: Context, clientId: String) {
      val job = OneTimeWorkRequest.Builder(ReplyWorker::class.java).setInputData(workDataOf(KEY to clientId))
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        // Before Android 12 this would need a notification of its own.
        job.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
      }
      WorkManager.getInstance(context)
        .enqueueUniqueWork(LINE, ExistingWorkPolicy.APPEND_OR_REPLACE, job.build())
        // Throws where the phone couldn't save the job, as when it is full.
        .result.get()
    }

    fun stopAll(context: Context) {
      WorkManager.getInstance(context).cancelUniqueWork(LINE)
    }
  }
}
