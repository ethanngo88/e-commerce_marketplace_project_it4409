import { Module } from '@nestjs/common';
import { SellersModule } from '../sellers/sellers.module';
import { ChatService } from './chat.service';
import { ConversationsController } from './conversations.controller';
import { SellerConversationsController } from './seller-conversations.controller';

@Module({
  imports: [SellersModule],
  controllers: [ConversationsController, SellerConversationsController],
  providers: [ChatService],
})
export class ChatModule {}
