import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApprovedSellerGuard } from '../../common/guards/approved-seller.guard';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import { ChatService, ChatViewer } from './chat.service';
import { conversationIdPipe } from './conversations.controller';
import {
  ChatUnreadCountDto,
  ConversationDto,
  MarkConversationReadDto,
  MessageDto,
  MessageListQueryDto,
  MessagePageDto,
  SendMessageDto,
} from './dto/chat.dto';

function seller(userId: string, storeId: string): ChatViewer {
  return { role: 'SELLER', userId, storeId };
}

/** Hộp thư của cửa hàng. Seller chỉ trả lời, không tự mở cuộc trò chuyện mới. */
@ApiTags('Seller Chat')
@ApiBearerAuth()
@UseGuards(ApprovedSellerGuard)
@Controller('seller/conversations')
export class SellerConversationsController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  @ApiOperation({ summary: 'Các cuộc trò chuyện của cửa hàng, mới nhất trước' })
  @ApiResponse({ status: 200, type: [ConversationDto] })
  list(
    @CurrentUser('id') userId: string,
    @CurrentStore('storeId') storeId: string,
    @Query() query: PageQueryDto,
  ): Promise<Paginated<ConversationDto>> {
    return this.chat.listConversations(seller(userId, storeId), query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Số tin nhắn khách gửi mà cửa hàng chưa đọc' })
  @ApiResponse({ status: 200, type: ChatUnreadCountDto })
  unreadCount(
    @CurrentUser('id') userId: string,
    @CurrentStore('storeId') storeId: string,
  ): Promise<ChatUnreadCountDto> {
    return this.chat.getUnreadCount(seller(userId, storeId));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Thông tin một cuộc trò chuyện' })
  @ApiResponse({ status: 200, type: ConversationDto })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  get(
    @CurrentUser('id') userId: string,
    @CurrentStore('storeId') storeId: string,
    @Param('id', conversationIdPipe) id: string,
  ): Promise<ConversationDto> {
    return this.chat.getConversation(seller(userId, storeId), id);
  }

  @Get(':id/messages')
  @ApiOperation({
    summary:
      'Tin nhắn của cuộc trò chuyện (before: xem tin cũ, after: polling)',
  })
  @ApiResponse({ status: 200, type: MessagePageDto })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  listMessages(
    @CurrentUser('id') userId: string,
    @CurrentStore('storeId') storeId: string,
    @Param('id', conversationIdPipe) id: string,
    @Query() query: MessageListQueryDto,
  ): Promise<MessagePageDto> {
    return this.chat.listMessages(seller(userId, storeId), id, query);
  }

  @Post(':id/messages')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Trả lời khách' })
  @ApiResponse({ status: 201, type: MessageDto })
  @ApiResponse({
    status: 400,
    description: 'VALIDATION_ERROR, CHAT_ATTACHMENT_INVALID',
  })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  send(
    @CurrentUser('id') userId: string,
    @CurrentStore('storeId') storeId: string,
    @Param('id', conversationIdPipe) id: string,
    @Body() dto: SendMessageDto,
  ): Promise<MessageDto> {
    return this.chat.sendMessage(seller(userId, storeId), id, dto);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu đã đọc tới tin mới nhất' })
  @ApiResponse({ status: 200, type: MarkConversationReadDto })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND' })
  markRead(
    @CurrentUser('id') userId: string,
    @CurrentStore('storeId') storeId: string,
    @Param('id', conversationIdPipe) id: string,
  ): Promise<MarkConversationReadDto> {
    return this.chat.markAsRead(seller(userId, storeId), id);
  }
}
